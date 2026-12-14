package observability

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCorrelationLogsAndRedaction(t *testing.T) {
	var output bytes.Buffer
	old := slog.Default()
	Configure(&output)
	t.Cleanup(func() { slog.SetDefault(old) })
	mux := http.NewServeMux()
	mux.HandleFunc("POST /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		Logger(r.Context()).Warn("store_error", "store", "mongodb")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte("unavailable"))
	})
	req := httptest.NewRequest("POST", "/items/123?token=query-secret", strings.NewReader("body-secret"))
	req.Header.Set(CorrelationHeader, "demo-123")
	req.Header.Set("Authorization", "Bearer auth-secret")
	req.Header.Set("Cookie", "session=cookie-secret")
	w := httptest.NewRecorder()
	HTTP(mux).ServeHTTP(w, req)
	if w.Code != 503 || w.Header().Get(CorrelationHeader) != "demo-123" {
		t.Fatalf("unexpected response: %d %v", w.Code, w.Header())
	}
	lines := strings.Split(strings.TrimSpace(output.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("logs: %s", output.String())
	}
	for _, line := range lines {
		var entry map[string]any
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			t.Fatal(err)
		}
		if entry["correlation_id"] != "demo-123" {
			t.Fatalf("missing correlation: %v", entry)
		}
		if entry["msg"] == "http_request" && (entry["status"] != float64(503) || entry["route"] != "POST /items/{id}") {
			t.Fatalf("bad access log: %v", entry)
		}
	}
	for _, secret := range []string{"query-secret", "body-secret", "auth-secret", "cookie-secret"} {
		if strings.Contains(output.String(), secret) {
			t.Fatalf("logged secret %q", secret)
		}
	}
}

func TestCorrelationInvalidAndMissingIDsAreReplaced(t *testing.T) {
	seen := map[string]bool{}
	for _, input := range []string{"", "bad\nid", strings.Repeat("a", 65), "кириллица"} {
		req := httptest.NewRequest("GET", "/missing", nil)
		req.Header.Set(CorrelationHeader, input)
		w := httptest.NewRecorder()
		HTTP(http.NotFoundHandler()).ServeHTTP(w, req)
		id := w.Header().Get(CorrelationHeader)
		if !validID(id) || id == input || seen[id] || w.Code != 404 {
			t.Fatalf("invalid generated ID %q for %q", id, input)
		}
		seen[id] = true
	}
}
