package cacheload

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCancellationDoesNotCancelSharedLoad(t *testing.T) {
	var group Group
	started, release, completed := make(chan struct{}), make(chan struct{}), make(chan struct{})
	ctx, cancel := context.WithCancel(context.Background())
	first := make(chan error, 1)
	go func() {
		_, _, err := group.Do(ctx, "key", time.Second, func(ctx context.Context) (any, error) {
			close(started)
			defer close(completed)
			select {
			case <-release:
				return "value", nil
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		})
		first <- err
	}()
	<-started
	cancel()
	if err := <-first; !errors.Is(err, context.Canceled) {
		t.Fatalf("error: %v", err)
	}
	// Join synchronously inside the loader's lifetime, then release it.
	time.AfterFunc(50*time.Millisecond, func() { close(release) })
	value, shared, err := group.Do(context.Background(), "key", time.Second, func(context.Context) (any, error) {
		t.Error("duplicate source load")
		return nil, nil
	})
	if err != nil || value != "value" || !shared {
		t.Fatalf("result: %v %v %v", value, shared, err)
	}
	<-completed
}

func TestDeadlineAndRetry(t *testing.T) {
	var group Group
	_, _, err := group.Do(context.Background(), "key", 20*time.Millisecond, func(ctx context.Context) (any, error) {
		<-ctx.Done()
		return nil, ctx.Err()
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error: %v", err)
	}
	value, _, err := group.Do(context.Background(), "key", time.Second, func(context.Context) (any, error) { return "retry", nil })
	if err != nil || value != "retry" {
		t.Fatalf("retry: %v %v", value, err)
	}
}

func TestDifferentKeysLoadIndependently(t *testing.T) {
	var group Group
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	var wg sync.WaitGroup
	for _, key := range []string{"a", "b"} {
		wg.Go(func() {
			_, _, _ = group.Do(context.Background(), key, time.Second, func(ctx context.Context) (any, error) {
				started <- struct{}{}
				select {
				case <-release:
				case <-ctx.Done():
				}
				return key, nil
			})
		})
	}
	for range 2 {
		select {
		case <-started:
		case <-time.After(time.Second):
			t.Fatal("keys blocked each other")
		}
	}
	close(release)
	wg.Wait()
}

// A controlled HTTP burst compares the same cold cache and 100 ms source with
// and without coalescing. It is a synthetic experiment, not a database benchmark.
func TestStampedeLoad(t *testing.T) {
	const clients = 64
	run := func(protected bool) int64 {
		var group Group
		var calls atomic.Int64
		var cached atomic.Bool
		load := func(ctx context.Context) (any, error) {
			if cached.Load() {
				return "value", nil
			}
			calls.Add(1)
			select {
			case <-time.After(100 * time.Millisecond):
			case <-ctx.Done():
				return nil, ctx.Err()
			}
			cached.Store(true)
			return "value", nil
		}
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var err error
			if protected {
				_, _, err = group.Do(r.Context(), "report", time.Second, load)
			} else {
				_, err = load(r.Context())
			}
			if err != nil {
				http.Error(w, "failed", 503)
				return
			}
			_, _ = w.Write([]byte("value"))
		}))
		defer server.Close()
		start := make(chan struct{})
		var wg sync.WaitGroup
		for range clients {
			wg.Go(func() {
				<-start
				resp, err := server.Client().Get(server.URL)
				if err != nil {
					t.Error(err)
					return
				}
				defer resp.Body.Close()
				body, err := io.ReadAll(resp.Body)
				if err != nil || resp.StatusCode != 200 || string(body) != "value" {
					t.Errorf("response: %d %s %v", resp.StatusCode, body, err)
				}
			})
		}
		close(start)
		wg.Wait()
		return calls.Load()
	}
	baseline, protected := run(false), run(true)
	t.Logf("clients=%d source_latency_ms=100 baseline_source_loads=%d protected_source_loads=%d", clients, baseline, protected)
	if baseline < 2 || protected != 1 {
		t.Fatalf("coalescing failed: baseline=%d protected=%d", baseline, protected)
	}
}
