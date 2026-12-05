package integration_test

import (
	"context"
	"testing"
	"time"

	"github.com/pradita/ac-project/service/api/internal/modules/monitoring"
)

// TestReadingRetention (IR1023): the hourly sweep deletes the sensor readings observed before the last 35 days, cut on
// the hour, and keeps the rest. The readings lie in 2000, before every other reading of the test database, so the
// sweep at 35 days and 90 minutes later deletes only the first of them.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestReadingRetention(t *testing.T) {
	srv := server(t)
	unit := newUnit(t, srv, "Retention AC")
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	gone := reading(t, unit, "temperature", 24, "°C", start.Add(30*time.Minute), "valid")
	kept := reading(t, unit, "temperature", 25, "°C", start.Add(time.Hour), "valid")

	t.Cleanup(func() { owner(t, `DELETE FROM monitoring.measurements WHERE event_id = $1`, kept) })

	swept, err := monitoring.SweepReadings(
		context.Background(),
		srv.DB,
		start.Add(monitoring.ReadingRetention+90*time.Minute),
	)
	if err != nil {
		t.Fatalf("SweepReadings: %v", err)
	}

	if swept != 1 {
		t.Fatalf("swept %d readings, want 1", swept)
	}

	var left []string

	for _, id := range []string{gone, kept} {
		var n int
		ownerScan(
			t,
			`SELECT count(*) FROM monitoring.measurements WHERE event_id = $1`,
			[]any{id},
			&n,
		)

		if n == 1 {
			left = append(left, id)
		}
	}

	if len(left) != 1 || left[0] != kept {
		t.Fatalf("left %v, want only the reading of 01:00 (%s)", left, kept)
	}
}
