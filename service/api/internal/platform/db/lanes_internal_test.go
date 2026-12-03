package db

import (
	"context"
	"testing"
	"time"

	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
)

// TestFullLaneWaitsOnlyForItsOwn: a full lane answers TIMEOUT once the caller's time is up, and the other lanes of the
// same pool stay open (IR951).
func TestFullLaneWaitsOnlyForItsOwn(t *testing.T) {
	t.Parallel()

	shares := newLanes(1)

	err := enter(t.Context(), shares.of(t.Context()))
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Millisecond)
	defer cancel()

	err = enter(ctx, shares.operations)
	if apperr.From(err).Code != apperr.Timeout {
		t.Errorf("a second operation got %v, want %s", err, apperr.Timeout)
	}

	for name, lane := range map[string]chan struct{}{
		"queries": shares.queries[0], "deeper queries": shares.queries[1], "principals": shares.principals,
	} {
		err = enter(t.Context(), lane)
		if err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}

	leave(shares.operations)

	err = enter(t.Context(), shares.operations)
	if err != nil {
		t.Errorf("after the first operation left: %v", err)
	}
}
