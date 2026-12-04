package energy

import (
	"testing"
	"time"
)

// TestWholeHours: the part of a period that the hourly sums cover; the minutes before and after it are read as samples.
func TestWholeHours(t *testing.T) {
	t.Parallel()

	clock := func(hour, minute int) time.Time { return time.Date(2026, 9, 14, hour, minute, 0, 0, time.UTC) }

	for name, test := range map[string]struct{ from, until, first, last time.Time }{
		"whole hours":               {clock(1, 0), clock(4, 0), clock(1, 0), clock(4, 0)},
		"minutes at both ends":      {clock(1, 10), clock(4, 20), clock(2, 0), clock(4, 0)},
		"one whole hour":            {clock(1, 59), clock(3, 0), clock(2, 0), clock(3, 0)},
		"within an hour":            {clock(1, 10), clock(1, 20), clock(1, 20), clock(1, 20)},
		"two hours, neither whole":  {clock(1, 10), clock(2, 20), clock(2, 20), clock(2, 20)},
		"a whole hour's first half": {clock(1, 0), clock(1, 30), clock(1, 30), clock(1, 30)},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			first, last := wholeHours(test.from, test.until)
			if !first.Equal(test.first) || !last.Equal(test.last) {
				t.Errorf(
					"wholeHours(%s, %s) = %s, %s; want %s, %s",
					test.from,
					test.until,
					first,
					last,
					test.first,
					test.last,
				)
			}
		})
	}
}
