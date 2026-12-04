// Package energy implements energy baselines, emission factors and energy summaries (FR-A13/A14/C06, D07, SR29).
package energy

import (
	"context"
	"errors"
	"math/big"
	"time"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
)

// Boundary is the 1A actual-data boundary (IR11).
const Boundary = "ac_input_electricity"

// slotsPerHour is the one-minute slots of an hour: a slot's kW sample counts as kW × 1/60 h (D07).
const slotsPerHour = 60

// errNotANumber is a sum the database did not answer as a number.
var errNotANumber = errors.New("not a number")

// Integration is the D07 60-second slot integration of power samples over units × [from, to).
type Integration struct {
	ExpectedSlots int
	ValidSlots    int
	KWh           *big.Rat // nil when no slot is valid
	Warnings      []string
}

// CheckRange validates a D07 energy range: UTC-minute aligned, from < to, at most 366 days.
func CheckRange(from, to time.Time) error {
	if from.IsZero() || to.IsZero() || !from.Before(to) || to.Sub(from) > 366*24*time.Hour ||
		!from.Equal(from.Truncate(time.Minute)) || !to.Equal(to.Truncate(time.Minute)) {
		return apperr.Fields(map[string]string{"period": keyEnergyRange})
	}

	return nil
}

// Integrate applies D07 / IR08 / IR11: per unit and minute, the sample exactly at the slot start (highest sequence,
// then lowest ID) counts only when measured, valid, in kW and on the ac_input_electricity boundary; its value / 60
// is the slot energy. Later samples within a slot are never substituted. The samples are energy's copy of the
// minute-slot power measurements (IR189). The period's whole hours come from energy.power_hours, which the database
// keeps summed up, and only the rest from the samples: a year of one unit is 8,760 rows instead of 525,600 (IR995).
func Integrate(
	ctx context.Context,
	call *ops.Call,
	units []uuid.UUID,
	from, until time.Time,
) (Integration, error) {
	out := Integration{
		ExpectedSlots: len(units) * int(until.Sub(from)/time.Minute),
		ValidSlots:    0,
		KWh:           nil,
		Warnings:      nil,
	}
	if len(units) == 0 {
		return out, nil
	}

	first, last := wholeHours(from, until)

	var (
		kilowatts             string
		estimated, otherBound bool
	)

	err := call.Tx.QueryRow(
		ctx,
		`SELECT coalesce(sum(s.slots), 0), coalesce(sum(s.kilowatts), 0)::text, coalesce(bool_or(s.estimated), false),
			coalesce(bool_or(s.other_boundary), false)
		FROM (
			SELECT valid_slots AS slots, kw AS kilowatts, non_measured AS estimated, boundary_mismatch AS other_boundary
				FROM energy.power_hours WHERE unit_id = ANY($1) AND hour >= $3 AND hour < $4
			UNION ALL SELECT slots, kilowatts, estimated, other_boundary FROM energy.power_slot_sums($1, $2, $3)
			UNION ALL SELECT slots, kilowatts, estimated, other_boundary FROM energy.power_slot_sums($1, $4, $5)
		) s`,
		units,
		from,
		first,
		last,
		until,
	).Scan(&out.ValidSlots, &kilowatts, &estimated, &otherBound)
	if err != nil {
		return out, apperr.Wrap(err, "select energy.power_hours")
	}

	if out.ValidSlots > 0 {
		sum, ok := new(big.Rat).SetString(kilowatts)
		if !ok {
			return out, apperr.Wrap(errNotANumber, "select energy.power_hours")
		}

		out.KWh = sum.Quo(sum, big.NewRat(slotsPerHour, 1))
	}

	if estimated {
		out.Warnings = append(out.Warnings, "non_measured_input")
	}

	if otherBound {
		out.Warnings = append(out.Warnings, "boundary_mismatch")
	}

	if out.ValidSlots < out.ExpectedSlots {
		out.Warnings = append(out.Warnings, "partial_coverage")
	}

	return out, nil
}

// wholeHours is the part of [from, until) made of whole hours; without one, both ends are until.
func wholeHours(from, until time.Time) (time.Time, time.Time) {
	first := from.Truncate(time.Hour)
	if first.Before(from) {
		first = first.Add(time.Hour)
	}

	last := until.Truncate(time.Hour)
	if !first.Before(last) {
		return until, until
	}

	return first, last
}

// Float returns a rational as float64 (nil stays nil).
func Float(r *big.Rat) *float64 {
	if r == nil {
		return nil
	}

	f, _ := r.Float64()

	return &f
}
