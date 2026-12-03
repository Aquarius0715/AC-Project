package db

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
)

// The connections a pool has beside those of the operations (pool_max_conns, else pgx's default).
const (
	queryConns     = 4 // for the internal queries of each depth
	principalConns = 2 // for reading who calls
	spareConns     = 1 // for what takes the pool directly, such as the demo clock
	extraConns     = ops.MaxQueryDepth*queryConns + principalConns + spareConns
)

// lanes share a pool's connections out by what they are for. An operation keeps its connection while it asks another
// service, whose answer needs a connection there, and its caller's principal, which needs one of identity-api. With one
// lane for everything, the operations of two services could hold every connection and wait for each other until their
// callers gave up (IR951). Here an operation waits for a query, a query for a deeper one, and all of them for
// principals, which wait for nothing.
type lanes struct {
	operations chan struct{}
	queries    [ops.MaxQueryDepth]chan struct{}
	principals chan struct{}
}

func newLanes(operations int32) *lanes {
	out := &lanes{
		operations: make(chan struct{}, operations),
		queries:    [ops.MaxQueryDepth]chan struct{}{},
		principals: make(chan struct{}, principalConns),
	}
	for i := range out.queries {
		out.queries[i] = make(chan struct{}, queryConns)
	}

	return out
}

// of is the lane of the operation or internal query that ctx serves.
func (l *lanes) of(ctx context.Context) chan struct{} {
	if depth := ops.QueryDepth(ctx); depth > 0 {
		return l.queries[depth-1]
	}

	return l.operations
}

// Principals is the Runner that reads who calls (auth.Authenticator), on connections nothing else waits for.
type Principals struct{ M *TxManager }

// Run implements ops.Runner.
func (p Principals) Run(
	ctx context.Context,
	readOnly bool,
	principal *ops.Principal,
	callback func(pgx.Tx) error,
) error {
	return p.M.run(ctx, p.M.lanesOf(readOnly).principals, readOnly, principal, callback)
}

// enter waits for a place in the lane; the caller gives it back with leave.
func enter(ctx context.Context, lane chan struct{}) error {
	select {
	case lane <- struct{}{}:
		return nil
	case <-ctx.Done():
		return apperr.From(ctx.Err())
	}
}

func leave(lane chan struct{}) { <-lane }
