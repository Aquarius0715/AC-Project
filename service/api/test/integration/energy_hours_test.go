package integration_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/seed"
)

// TestEnergyHours (IR995): the sums of whole hours follow the samples. A later reading of a minute replaces the first,
// a late one is added, a deleted one is taken away, and a period that starts or ends within an hour counts its own
// minutes.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestEnergyHours(t *testing.T) {
	srv := server(t)
	unit := newUnit(t, srv, "Hours AC")
	sensor := uuid.NewString()
	start := time.Date(2026, 9, 13, 10, 0, 0, 0, time.UTC)

	// they are samples without a measurement, which TestReplicas would miss
	t.Cleanup(
		func() { owner(t, `DELETE FROM energy.ref_power_samples WHERE sensor_id = $1`, sensor) },
	)

	sample := func(minute, sequence int, kilowatts float64) {
		owner(
			t,
			`INSERT INTO energy.ref_power_samples (sensor_id, observed_at, sequence, tenant_id, unit_id, value, unit, origin,
				quality, boundary_id, event_id)
			VALUES ($1,$2,$3,$4,$5,$6,'kW','measured','valid','ac_input_electricity',$7)
			ON CONFLICT (sensor_id, observed_at, sequence) DO UPDATE SET value = EXCLUDED.value`,
			sensor,
			start.Add(time.Duration(minute)*time.Minute),
			sequence,
			seed.ID("tenant-a"),
			unit,
			kilowatts,
			uuid.NewString(),
		)
	}
	check := func(what string, from, until int, want float64) {
		t.Helper()

		minuteAt := func(minute int) string { return start.Add(time.Duration(minute) * time.Minute).Format(time.RFC3339) }

		code, resp := post(
			srv,
			hq(),
			"energy.summary",
			fmt.Sprintf(
				`{"from":%q,"to":%q,"unitIds":[%q]}`,
				minuteAt(from),
				minuteAt(until),
				unit,
			),
		)
		if code != 200 {
			t.Fatalf("%s: %d %v", what, code, resp)
		}

		if kwh := asNum(t, asObj(t, data(resp)["totals"])["kWh"]); kwh != want {
			t.Errorf("%s: %v kWh, want %v", what, kwh, want)
		}
	}

	for minute := range 180 { // 6 kW for three hours: 0.1 kWh a minute
		sample(minute, 1, 6)
	}

	check("three whole hours", 0, 180, 18)
	check("minutes at both ends", 30, 150, 12)
	check("within one hour", 70, 80, 1)

	sample(61, 2, 66)
	check("a later reading of a minute replaces the first", 0, 180, 19)

	sample(61, 2, 126)
	check("a corrected reading", 0, 180, 20)

	sample(200, 1, 60)
	check("a late reading of another hour", 0, 240, 21)

	owner(t, `DELETE FROM energy.ref_power_samples WHERE sensor_id = $1 AND sequence = 2`, sensor)
	check("a deleted reading", 0, 240, 19)
}
