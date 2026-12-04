package ops

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

// A body as long as the limit is read whole; one byte more is refused (IR983).
func TestReadBodyLimit(t *testing.T) {
	t.Parallel()

	for extra, allowed := range map[int]bool{0: true, 1: false} {
		size := int(bodyLimit(opUnitsSave)) + extra
		req := httptest.NewRequestWithContext(
			t.Context(),
			http.MethodPost,
			"/",
			strings.NewReader(strings.Repeat("x", size)),
		)

		body, err := readBody(echo.New().NewContext(req, httptest.NewRecorder()), opUnitsSave)
		if (err == nil) != allowed || allowed && len(body) != size {
			t.Errorf("%d bytes over the limit: %d read, %v", extra, len(body), err)
		}
	}
}

// A caller's depth is taken as it is up to the longest chain; one without a valid depth is an operation's (IR983).
func TestWithQueryDepth(t *testing.T) {
	t.Parallel()

	for header, want := range map[string]int{"": 1, "0": 1, "1": 1, "2": MaxQueryDepth} {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/", http.NoBody)
		req.Header.Set(QueryDepthHeader, header)

		ctx, err := withQueryDepth(echo.New().NewContext(req, httptest.NewRecorder()))
		if err != nil || QueryDepth(ctx) != want {
			t.Errorf("depth %q: %v, want %d", header, err, want)
		}
	}
}

// A query asked while another is served names one level more, so a ring of services ends at the longest chain.
func TestQueryRequestNamesItsDepth(t *testing.T) {
	t.Parallel()

	ctx := context.WithValue(t.Context(), queryDepthKey{}, 1)
	call := new(Call)
	call.Principal = new(Principal)

	base, err := url.Parse("http://owner")
	if err != nil {
		t.Fatal(err)
	}

	req, err := newQueryRequest(ctx, call, base, "q", nil, "token")
	if err != nil {
		t.Fatal(err)
	}

	if got := req.Header.Get(QueryDepthHeader); got != "2" {
		t.Errorf("depth %q, want 2", got)
	}
}
