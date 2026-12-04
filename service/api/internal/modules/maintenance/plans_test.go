package maintenance_test

import (
	"testing"
	"time"

	"github.com/pradita/ac-project/service/api/internal/modules/maintenance"
)

func TestNextOccurrence(t *testing.T) {
	t.Parallel()

	parse := func(s string) time.Time {
		v, _ := time.Parse(time.RFC3339, s)

		return v
	}
	for _, testCase := range []struct {
		from     string
		months   int
		anchor   int
		expected string
	}{
		{"2026-09-08T01:00:00Z", 3, 8, "2026-12-08T01:00:00Z"},
		{"2026-01-31T00:00:00Z", 1, 31, "2026-02-28T00:00:00Z"},
		{"2026-02-28T00:00:00Z", 1, 31, "2026-03-31T00:00:00Z"},
		// 07:00 on the 1st in Malaysia is still the day before in UTC (IR988)
		{"2026-10-31T23:00:00Z", 1, 1, "2026-11-30T23:00:00Z"},
		{"2027-01-31T23:00:00Z", 1, 1, "2027-02-28T23:00:00Z"},
		{"2027-01-30T23:00:00Z", 1, 31, "2027-02-27T23:00:00Z"},
		{"2026-11-15T09:30:00Z", 2, 15, "2027-01-15T09:30:00Z"},
		{"2028-01-30T00:00:00Z", 1, 30, "2028-02-29T00:00:00Z"},
	} {
		if got := maintenance.NextOccurrence(
			parse(testCase.from),
			testCase.months,
			testCase.anchor,
		); !got.Equal(
			parse(testCase.expected),
		) {
			t.Errorf(
				"%s +%d (day %d): %s want %s",
				testCase.from,
				testCase.months,
				testCase.anchor,
				got.Format(time.RFC3339),
				testCase.expected,
			)
		}
	}
}
