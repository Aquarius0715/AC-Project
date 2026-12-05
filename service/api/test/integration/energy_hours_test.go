package integration_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/modules/energy"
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

// TestPowerRetention (IR1008): the sweep deletes the minute samples older than a year and keeps the sums of their
// hours, so the energy of that period stays; a recent sample stays, and an hour sum older than seven years goes.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestPowerRetention(t *testing.T) {
	srv := server(t)
	unit := newUnit(t, srv, "Retention AC")
	sensor := uuid.NewString()
	now := clock()
	old := now.Add(-energy.SampleRetention - 48*time.Hour).Truncate(time.Hour)
	recent := now.Add(-10 * 24 * time.Hour).Truncate(time.Hour)
	ancient := now.Add(-energy.HourRetention - 48*time.Hour).Truncate(time.Hour)

	t.Cleanup(func() {
		owner(t, `DELETE FROM energy.ref_power_samples WHERE sensor_id = $1`, sensor)
		owner(t, `DELETE FROM energy.power_hours WHERE unit_id = $1`, unit)
	})

	for minute := range 120 { // 6 kW for two hours, a year and two days ago: 12 kWh
		owner(
			t,
			`INSERT INTO energy.ref_power_samples (sensor_id, observed_at, sequence, tenant_id, unit_id, value, unit, origin,
				quality, boundary_id, event_id)
			VALUES ($1,$2,1,$3,$4,6,'kW','measured','valid','ac_input_electricity',$5)`,
			sensor,
			old.Add(time.Duration(minute)*time.Minute),
			seed.ID("tenant-a"),
			unit,
			uuid.NewString(),
		)
	}

	owner(
		t,
		`INSERT INTO energy.ref_power_samples (sensor_id, observed_at, sequence, tenant_id, unit_id, value, unit, origin,
			quality, boundary_id, event_id)
		VALUES ($1,$2,1,$3,$4,6,'kW','measured','valid','ac_input_electricity',$5)`,
		sensor,
		recent,
		seed.ID("tenant-a"),
		unit,
		uuid.NewString(),
	)
	owner(
		t,
		`INSERT INTO energy.power_hours (tenant_id, unit_id, hour, valid_slots, kw) VALUES ($1,$2,$3,60,360)`,
		seed.ID("tenant-a"),
		unit,
		ancient,
	)

	kWh := func() float64 {
		t.Helper()

		code, resp := post(
			srv,
			hq(),
			"energy.summary",
			fmt.Sprintf(
				`{"from":%q,"to":%q,"unitIds":[%q]}`,
				old.Format(time.RFC3339),
				old.Add(2*time.Hour).Format(time.RFC3339),
				unit,
			),
		)
		if code != 200 {
			t.Fatalf("energy.summary: %d %v", code, resp)
		}

		return asNum(t, asObj(t, data(resp)["totals"])["kWh"])
	}

	if got := kWh(); got != 12 {
		t.Fatalf("before the sweep: %v kWh, want 12", got)
	}

	swept, err := energy.SweepAll(context.Background(), srv.DB, now)
	if err != nil {
		t.Fatal(err)
	}

	if swept.Samples < 120 || swept.Hours < 1 {
		t.Errorf("swept %+v, want at least 120 samples and 1 hour sum", swept)
	}

	if got := kWh(); got != 12 {
		t.Errorf("after the sweep: %v kWh, want the 12 of the kept hour sums", got)
	}

	var samples, hours int

	ownerScan(
		t,
		`SELECT count(*) FROM energy.ref_power_samples WHERE sensor_id = $1`,
		[]any{sensor},
		&samples,
	)
	ownerScan(t, `SELECT count(*) FROM energy.power_hours WHERE unit_id = $1`, []any{unit}, &hours)

	if samples != 1 || hours != 3 { // the recent sample; the two old hours and the recent one
		t.Errorf("left %d samples and %d hour sums, want 1 and 3", samples, hours)
	}
}
