package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/perceptron322/poster/internal/observability"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/bson"
)

// =============================================================================
// КОНСТАНТЫ И LUA-СКРИПТЫ (Атомарная критическая операция)
// =============================================================================

const (
	eventCacheTTL        = time.Minute
	ticketReservationTTL = 15 * time.Minute
	eventReportCacheKey  = "poster:cache:report:events:v1"
	eventReportCacheTTL  = 10 * time.Minute
)

const reserveScriptBody = `
	local stock_key = KEYS[1]
	local booking_key = KEYS[2]
	local quantity = tonumber(ARGV[1])
	local ttl = tonumber(ARGV[2])
	local booking_value = ARGV[3]

	if redis.call('EXISTS', booking_key) == 1 then
		return {err = "already_booked"}
	end

	local available = tonumber(redis.call('HGET', stock_key, 'available'))
	if not available or available < quantity then
		return {err = "not_enough_tickets"}
	end

	redis.call('HINCRBY', stock_key, 'available', -quantity)
	redis.call('SET', booking_key, booking_value, 'EX', ttl)

	return {ok = "success"}
`

const releaseScriptBody = `
	local stock_key = KEYS[1]
	local booking_key = KEYS[2]
	local want_value = ARGV[1]
	local quantity = tonumber(ARGV[2])

	if redis.call('GET', booking_key) == want_value then
		redis.call('DEL', booking_key)
		redis.call('HINCRBY', stock_key, 'available', quantity)
		return 1
	end
	return 0
`

var (
	reserveLua *redis.Script
	releaseLua *redis.Script
)

func init() {
	reserveLua = redis.NewScript(reserveScriptBody)
	releaseLua = redis.NewScript(releaseScriptBody)
}

// cacheGet prefers the primary for the freshest cache entry and retries reads
// against the replica when the primary is unavailable. Redis replicas are
// read-only; all mutations continue to use cache.
func (s *server) cacheGet(ctx context.Context, key string) ([]byte, error) {
	read := func(client *redis.Client) ([]byte, error) {
		readCtx, cancel := context.WithTimeout(ctx, cacheIOTimeout)
		defer cancel()
		return client.Get(readCtx, key).Bytes()
	}
	body, err := read(s.cache)
	if err == nil || errors.Is(err, redis.Nil) {
		return body, err
	}
	if s.cacheReplica != nil {
		if replicaBody, replicaErr := read(s.cacheReplica); replicaErr == nil || errors.Is(replicaErr, redis.Nil) {
			return replicaBody, replicaErr
		}
	}
	return nil, err
}

// =============================================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ДЛЯ КЛЮЧЕЙ REDIS
// =============================================================================

func eventCacheKey(id int) string {
	return "poster:cache:event:v1:" + strconv.Itoa(id)
}

func ticketReservationKey(eventID, userID int) string {
	return fmt.Sprintf("poster:reservation:event:%d:user:%d", eventID, userID)
}

func eventStockKey(id int) string {
	return fmt.Sprintf("poster:stock:event:%d", id)
}

func (s *server) syncEventStock(ctx context.Context, id, available int) {
	if err := s.cache.HSet(ctx, eventStockKey(id), "available", available).Err(); err != nil {
		observability.Logger(ctx).Warn("stock_sync_error", "event_id", id, "error_type", observability.ErrorType(err))
	}
}

func viewsKey(now time.Time) string {
	return "poster:rank:event-views:" + now.UTC().Format("2006-01-02")
}

// =============================================================================
// REDIS: БИЗНЕС-ЛОГИКА (Атомарное резервирование и кэширование)
// =============================================================================

type ticketReservation struct {
	Token     string    `json:"reservation_id"`
	ExpiresAt time.Time `json:"expires_at"`
}

func (s *server) reserveTicket(r request) (any, error) {
	ctx := r.Context()

	e, err := getEvent(ctx, s.db, r.id)
	if err != nil {
		return nil, err
	}
	if e.Available < 1 {
		return nil, conflict("Продажа закрыта или нет доступных билетов")
	}
	if err := s.cache.HSetNX(ctx, eventStockKey(r.id), "available", e.Available).Err(); err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}

	var raw [24]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return nil, err
	}
	token := hex.EncodeToString(raw[:])
	bookingValue := fmt.Sprintf("%d:%s", r.user.ID, token)
	quantity := 1

	result, err := reserveLua.Run(ctx, s.cache, []string{
		eventStockKey(r.id),
		ticketReservationKey(r.id, r.user.ID),
	}, quantity, int(ticketReservationTTL.Seconds()), bookingValue).Result()

	if err != nil {
		// Бизнес-ошибки из Lua: {err = "..."}
		switch err.Error() {
		case "already_booked":
			return nil, conflict("Билет уже зарезервирован вами")
		case "not_enough_tickets":
			return nil, conflict("Билеты закончились в момент резервирования")
		}
		// Инфраструктурная ошибка Redis
		observability.Logger(ctx).Warn("reservation_error", "event_id", r.id, "error_type", observability.ErrorType(err))
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}

	// Успех: {ok = "success"} → []interface{}{"ok", "success"} или "success"
	switch v := result.(type) {
	case string:
		if v == "success" {
			return ticketReservation{
				Token:     token,
				ExpiresAt: time.Now().Add(ticketReservationTTL).UTC(),
			}, nil
		}
	case []interface{}:
		if len(v) == 2 {
			if k, _ := v[0].(string); k == "ok" {
				return ticketReservation{
					Token:     token,
					ExpiresAt: time.Now().Add(ticketReservationTTL).UTC(),
				}, nil
			}
		}
	}
	observability.Logger(ctx).Error("reservation_invalid_result", "event_id", r.id)
	return nil, &problem{500, "internal_error", "Ошибка обработки резервирования"}
}

func (s *server) releaseTicket(r request) (any, error) {
	token := r.URL.Query().Get("reservation_id")
	want := fmt.Sprintf("%d:%s", r.user.ID, token)
	quantity := 1

	n, err := releaseLua.Run(r.Context(), s.cache, []string{
		eventStockKey(r.id),
		ticketReservationKey(r.id, r.user.ID),
	}, want, quantity).Int()

	if err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}

	if n == 0 {
		return nil, conflict("Резервирование не найдено, истекло или принадлежит другому пользователю")
	}

	return nil, nil
}

func (s *server) invalidateTicketReservation(ctx context.Context, id int) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()

	iter := s.cache.Scan(ctx, 0, fmt.Sprintf("poster:reservation:event:%d:*", id), 100).Iterator()
	for iter.Next(ctx) {
		if err := s.cache.Del(ctx, iter.Val()).Err(); err != nil {
			observability.Logger(ctx).Warn("reservation_invalidate_error", "event_id", id, "error_type", observability.ErrorType(err))
		}
	}
	if err := iter.Err(); err != nil {
		observability.Logger(ctx).Warn("reservation_scan_error", "event_id", id, "error_type", observability.ErrorType(err))
	}
}

func (s *server) cachedPublicEvent(r request) (any, error) {
	e, status, err := cachedValue(s, r.Context(), eventCacheKey(r.id), eventCacheTTL, "PostgreSQL", func(ctx context.Context) (event, error) {
		return scanEvent(s.db.QueryRowContext(ctx, eventSelect+" WHERE e.event_id=$1 AND "+upcoming, r.id))
	})
	if err != nil {
		return nil, err
	}
	r.writer.Header().Add("Access-Control-Expose-Headers", "X-Cache-Status")
	r.writer.Header().Set("X-Cache-Status", status)
	s.recordEventView(r.Context(), e.ID)
	return e, nil
}

func (s *server) invalidateEventCache(ctx context.Context, id int) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
	defer cancel()
	if err := s.cache.Del(ctx, eventCacheKey(id)).Err(); err != nil && !errors.Is(err, redis.Nil) {
		observability.Logger(ctx).Warn("cache_invalidate_error", "event_id", id, "error_type", observability.ErrorType(err))
	}
}

type popularEvent struct {
	EventID int   `json:"event_id"`
	Views   int64 `json:"views"`
}

func (s *server) recordEventView(ctx context.Context, id int) {
	now := time.Now().UTC()
	key := viewsKey(now)
	expires := time.Date(now.Year(), now.Month(), now.Day()+3, 0, 0, 0, 0, time.UTC)

	pipe := s.cache.Pipeline()
	pipe.ZIncrBy(ctx, key, 1, strconv.Itoa(id))
	pipe.ExpireAt(ctx, key, expires)
	if _, err := pipe.Exec(ctx); err != nil {
		observability.Logger(ctx).Warn("view_record_error", "event_id", id, "error_type", observability.ErrorType(err))
	}
}

func (s *server) popularEvents(r request) (any, error) {
	limit, offset, err := pagination(r)
	if err != nil {
		return nil, err
	}

	values, err := s.cache.ZRevRangeWithScores(r.Context(), viewsKey(time.Now()), int64(offset), int64(offset+limit-1)).Result()
	if err != nil && s.cacheReplica != nil {
		values, err = s.cacheReplica.ZRevRangeWithScores(r.Context(), viewsKey(time.Now()), int64(offset), int64(offset+limit-1)).Result()
	}
	if err != nil && s.cacheReplica != nil {
		values, err = s.cacheReplica.ZRevRangeWithScores(r.Context(), viewsKey(time.Now()), int64(offset), int64(offset+limit-1)).Result()
	}
	if err != nil {
		return nil, &problem{503, "unavailable", "Redis недоступен"}
	}

	items := make([]popularEvent, 0, len(values))
	for _, value := range values {
		id, err := strconv.Atoi(value.Member.(string))
		if err != nil {
			observability.Logger(r.Context()).Warn("ranking_invalid_member")
			continue
		}
		items = append(items, popularEvent{EventID: id, Views: int64(value.Score)})
	}
	return items, nil
}

// =============================================================================
// MONGODB: КЭШИРОВАНИЕ ОТЧЁТА (Cache-Aside)
// =============================================================================

type eventReport struct {
	ByType           []bson.M  `bson:"by_type" json:"by_type"`
	ByRatingBucket   []bson.M  `bson:"by_rating_bucket" json:"by_rating_bucket"`
	TopRatedEvents   []bson.M  `bson:"top_rated_events" json:"top_rated_events"`
	RefreshedAt      time.Time `bson:"refreshed_at" json:"refreshed_at"`
	SourceCollection string    `bson:"source_collection" json:"source_collection"`
}

func (s *server) cachedEventReport(r request) (any, error) {
	report, status, err := cachedValue(s, r.Context(), eventReportCacheKey, eventReportCacheTTL, "MongoDB", func(ctx context.Context) (eventReport, error) {
		var report eventReport
		err := s.content.Collection("event_report_summary").FindOne(ctx, bson.M{"_id": "summary"}).Decode(&report)
		return report, contentError(err)
	})
	if err != nil {
		return nil, err
	}
	r.writer.Header().Add("Access-Control-Expose-Headers", "X-Cache-Status")
	r.writer.Header().Set("X-Cache-Status", status)
	return report, nil
}
