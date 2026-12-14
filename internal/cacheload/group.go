// Package cacheload coalesces overlapping loads of one key within an API process.
package cacheload

import (
	"context"
	"time"

	"golang.org/x/sync/singleflight"
)

type Group struct{ flights singleflight.Group }

// Do gives a shared load its own bounded lifetime. Cancellation of any caller
// stops only that caller's wait; it does not cancel work needed by other callers.
func (g *Group) Do(ctx context.Context, key string, timeout time.Duration, load func(context.Context) (any, error)) (any, bool, error) {
	if err := ctx.Err(); err != nil {
		return nil, false, err
	}
	result := g.flights.DoChan(key, func() (any, error) {
		loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
		defer cancel()
		return load(loadCtx)
	})
	select {
	case <-ctx.Done():
		return nil, false, ctx.Err()
	case r := <-result:
		return r.Val, r.Shared, r.Err
	}
}
