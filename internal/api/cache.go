package api

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/perceptron322/poster/internal/observability"
	"github.com/redis/go-redis/v9"
)

const (
	cacheLoadTimeout = 5 * time.Second
	cacheIOTimeout   = 300 * time.Millisecond
)

// cachedValue protects both event cards and reports. The second cache read
// closes the gap between the initial miss and joining the in-flight load.
func cachedValue[T any](s *server, ctx context.Context, key string, ttl time.Duration, source string, load func(context.Context) (T, error)) (T, string, error) {
	started := time.Now()
	logger := observability.Logger(ctx).With("cache_key", key, "source", source)
	read := func(ctx context.Context) (T, bool) {
		var value T
		body, err := s.cacheGet(ctx, key)
		if err == nil {
			if json.Unmarshal(body, &value) == nil {
				return value, true
			}
			observability.Logger(ctx).Warn("cache_invalid", "cache_key", key)
		} else if !errors.Is(err, redis.Nil) {
			observability.Logger(ctx).Warn("cache_unavailable", "cache_key", key, "error_type", observability.ErrorType(err))
		}
		return value, false
	}
	if value, ok := read(ctx); ok {
		logger.Info("cache_result", "cache_status", "hit", "duration_ms", float64(time.Since(started).Microseconds())/1000)
		return value, "HIT (Redis)", nil
	}
	value, shared, err := s.cacheLoads.Do(ctx, key, cacheLoadTimeout, func(loadCtx context.Context) (any, error) {
		if value, ok := read(loadCtx); ok {
			return value, nil
		}
		loadLogger := observability.Logger(loadCtx).With("cache_key", key, "source", source)
		loadLogger.Info("cache_source_load")
		value, err := load(loadCtx)
		if err != nil {
			loadLogger.Warn("cache_source_error", "error_type", observability.ErrorType(err))
			return nil, err
		}
		body, err := json.Marshal(value)
		if err != nil {
			return nil, err
		}
		writeCtx, cancel := context.WithTimeout(loadCtx, cacheIOTimeout)
		defer cancel()
		if err := s.cache.Set(writeCtx, key, body, ttl).Err(); err != nil {
			loadLogger.Warn("cache_write_error", "error_type", observability.ErrorType(err))
		}
		return value, nil
	})
	logger.Info("cache_result", "cache_status", "miss", "shared", shared, "success", err == nil,
		"duration_ms", float64(time.Since(started).Microseconds())/1000)
	if err != nil {
		var zero T
		return zero, "", err
	}
	return value.(T), "MISS (" + source + ")", nil
}
