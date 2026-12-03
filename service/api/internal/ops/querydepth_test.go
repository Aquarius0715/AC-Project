package ops_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
)

// TestQueryDepthIsLimited: a chain of internal queries longer than the database connections provide for is refused
// before it waits for one (IR951).
func TestQueryDepthIsLimited(t *testing.T) {
	t.Parallel()

	const token = "internal"

	req := httptest.NewRequestWithContext(
		t.Context(),
		http.MethodPost,
		"/",
		strings.NewReader(`{"n":1}`),
	)
	req.Header.Set(ops.InternalTokenHeader, token)
	req.Header.Set(ops.QueryDepthHeader, "3")

	ectx := echo.New().NewContext(req, httptest.NewRecorder())
	ectx.SetPathValues(echo.PathValues{{Name: "query", Value: queryTwice}})

	err := twiceRegistry().ServeQuery(token)(ectx)
	if apperr.From(err).Code != apperr.Unavailable {
		t.Fatalf("a query of depth 3 answered %v, want %s", err, apperr.Unavailable)
	}
}
