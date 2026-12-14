// Package observability supplies JSON logs and request correlation without logging credentials.
package observability

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"
)

const CorrelationHeader = "X-Correlation-ID"

type loggerKey struct{}

func Configure(w io.Writer) {
	slog.SetDefault(slog.New(slog.NewJSONHandler(w, nil)))
}

func Logger(ctx context.Context) *slog.Logger {
	if logger, ok := ctx.Value(loggerKey{}).(*slog.Logger); ok {
		return logger
	}
	return slog.Default()
}

// ErrorType deliberately excludes error text, which can contain SQL values or credentials.
func ErrorType(err error) string { return fmt.Sprintf("%T", err) }

func validID(id string) bool {
	if len(id) == 0 || len(id) > 64 {
		return false
	}
	for _, c := range id {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.') {
			return false
		}
	}
	return true
}

type response struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (w *response) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *response) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.ResponseWriter.WriteHeader(status)
	if status >= 200 {
		w.status = status
	}
}

func (w *response) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(body)
	w.bytes += n
	return n, err
}

// HTTP also covers authentication failures, unknown routes and cross-origin rejections.
func HTTP(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get(CorrelationHeader)
		if !validID(id) {
			var raw [16]byte
			_, _ = rand.Read(raw[:])
			id = hex.EncodeToString(raw[:])
		}
		logger := slog.Default().With("correlation_id", id)
		r = r.WithContext(context.WithValue(r.Context(), loggerKey{}, logger))
		w.Header().Set(CorrelationHeader, id)
		w.Header().Add("Access-Control-Expose-Headers", CorrelationHeader)
		wrapped := &response{ResponseWriter: w}
		started := time.Now()
		defer func() {
			status := wrapped.status
			if status == 0 {
				status = http.StatusOK
			}
			if p := recover(); p != nil {
				logger.Error("http_panic", "panic_type", fmt.Sprintf("%T", p))
				logger.Error("http_request", "method", r.Method, "route", r.Pattern,
					"status", 500, "duration_ms", float64(time.Since(started).Microseconds())/1000)
				panic(p) // Let net/http close the response; do not pretend a partial response succeeded.
			}
			logger.Info("http_request", "method", r.Method, "route", r.Pattern,
				"status", status, "bytes", wrapped.bytes,
				"duration_ms", float64(time.Since(started).Microseconds())/1000)
		}()
		next.ServeHTTP(wrapped, r)
	})
}

// RedisLogger adapts the driver's independent logger to the application's JSON sink.
// Only the message template is retained: interpolated driver errors can contain data.
type RedisLogger struct{}

func (RedisLogger) Printf(ctx context.Context, format string, _ ...any) {
	Logger(ctx).Warn("redis_client", "message_template", format)
}
