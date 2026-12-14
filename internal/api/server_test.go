package api

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestWriteErrorUsesStableJSONAndHidesInternalDetails(t *testing.T) {
	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantCode   string
	}{
		{name: "validation", err: invalid("Некорректное поле"), wantStatus: 400, wantCode: "invalid_request"},
		{name: "not found", err: missing, wantStatus: 404, wantCode: "not_found"},
		{name: "internal", err: errors.New("password=do-not-return"), wantStatus: 500, wantCode: "internal_error"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			writeError(w, tt.err)
			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", w.Code, tt.wantStatus)
			}
			if got := w.Header().Get("Content-Type"); !strings.HasPrefix(got, "application/json") {
				t.Fatalf("Content-Type = %q", got)
			}
			var got struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
				t.Fatalf("invalid JSON error response: %v", err)
			}
			if got.Code != tt.wantCode || got.Message == "" {
				t.Fatalf("response = %#v", got)
			}
			if strings.Contains(w.Body.String(), "do-not-return") {
				t.Fatal("internal error details leaked into response")
			}
		})
	}
}

func TestPopularEventsReturnsUnavailableWhenBothRedisNodesAreDown(t *testing.T) {
	newUnavailableClient := func(addr string) *redis.Client {
		return redis.NewClient(&redis.Options{
			Addr: addr, MaxRetries: 0,
			DialTimeout:  25 * time.Millisecond,
			ReadTimeout:  25 * time.Millisecond,
			WriteTimeout: 25 * time.Millisecond,
		})
	}
	primary := newUnavailableClient("127.0.0.1:1")
	replica := newUnavailableClient("127.0.0.1:2")
	defer primary.Close()
	defer replica.Close()

	r := request{Request: httptest.NewRequest("GET", "/api/v1/events/popular", nil)}
	_, err := (&server{cache: primary, cacheReplica: replica}).popularEvents(r)
	var got *problem
	if !errors.As(err, &got) || got.status != 503 || got.Code != "unavailable" {
		t.Fatalf("error = %#v, want 503 unavailable", err)
	}
}

type decodeInput struct {
	Name string `json:"name"`
}

func TestDecodeRejectsMalformedRequestsBeforeHandler(t *testing.T) {
	for _, body := range []string{``, `[]`, `{"unknown":true}`, `{"name":12}`, `{"name":null}`, `{"name":"ok"} {}`} {
		t.Run(body, func(t *testing.T) {
			w := httptest.NewRecorder()
			req := request{Request: httptest.NewRequest("POST", "/", strings.NewReader(body)), writer: w}
			req.Header.Set("Content-Type", "application/json")
			var input decodeInput
			if err := decode(req, &input); err == nil {
				t.Fatalf("decode accepted invalid JSON body %q", body)
			}
		})
	}
}
