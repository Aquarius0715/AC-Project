package ops

import (
	"context"
	"strconv"

	"github.com/labstack/echo/v5"

	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
)

// QueryDepthHeader tells the owning service how many internal queries led to this one: 1 for a query an operation asks,
// 2 for one that query asks in turn.
const QueryDepthHeader = "X-Query-Depth"

// MaxQueryDepth is the longest chain of internal queries between the services. Each depth has database connections of
// its own (platform/db), so a chain only ever waits for a deeper one and the services cannot wait for each other in a
// circle (IR951). A longer chain is refused: it would need connections this count does not provide.
const MaxQueryDepth = 2

type queryDepthKey struct{}

// QueryDepth is the depth of the internal query ctx serves, 0 for an operation.
func QueryDepth(ctx context.Context) int {
	depth, _ := ctx.Value(queryDepthKey{}).(int)

	return depth
}

// withQueryDepth is the context of the internal query a request asks for; a caller that names no depth is an operation.
func withQueryDepth(ectx *echo.Context) (context.Context, error) {
	depth, err := strconv.Atoi(ectx.Request().Header.Get(QueryDepthHeader))
	if err != nil || depth < 1 {
		depth = 1
	}

	if depth > MaxQueryDepth {
		return nil, apperr.E(apperr.Unavailable, apperr.KeyUnavailable)
	}

	return context.WithValue(ectx.Request().Context(), queryDepthKey{}, depth), nil
}
