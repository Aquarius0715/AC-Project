package energy

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/platform/authz"
	"github.com/pradita/ac-project/service/api/internal/platform/db"
)

// How long the power readings are kept (IR1008, decided 2026-12-05): the minute samples for a year, the sums of their
// hours (energy.power_hours) for seven, the energy and MRV evidence of the hourly measurements.
const (
	SampleRetention = 365 * 24 * time.Hour
	HourRetention   = 7 * 365 * 24 * time.Hour
)

// sweepBatch is how many samples one transaction deletes, so a first sweep of a large table holds no long lock.
const sweepBatch = 50_000

// Swept is what one sweep deleted.
type Swept struct {
	Samples, Hours int64
}

// SweepAll deletes, in every tenant, the minute samples older than SampleRetention and the hour sums older than
// HourRetention. The samples go with energy.keep_hours on, so the sums of their hours stay (the delete trigger of
// ref_power_samples would sum them up again from what is left). Whole hours go: the cut is on the hour.
func SweepAll(ctx context.Context, txm *db.TxManager, now time.Time) (Swept, error) {
	var out Swept

	rows, err := txm.Writer.Query(ctx, `SELECT id FROM platform.tenants ORDER BY id`)
	if err != nil {
		return out, apperr.Wrap(err, "select platform.tenants")
	}

	tenants, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return out, apperr.Wrap(err, "select platform.tenants")
	}

	samplesBefore := now.Add(-SampleRetention).Truncate(time.Hour)
	hoursBefore := now.Add(-HourRetention).Truncate(time.Hour)

	for _, tenant := range tenants {
		swept, err := sweepTenant(ctx, txm, tenant, samplesBefore, hoursBefore)
		out.Samples += swept.Samples
		out.Hours += swept.Hours

		if err != nil {
			return out, err
		}
	}

	return out, nil
}

// sweepTenant is SweepAll in one tenant: the samples in batches, each in its own transaction, then the hour sums.
func sweepTenant(
	ctx context.Context,
	txm *db.TxManager,
	tenant uuid.UUID,
	samplesBefore, hoursBefore time.Time,
) (Swept, error) {
	var out Swept

	run := func(callback func(tx pgx.Tx) error) error {
		return apperr.Wrap(
			txm.Run(ctx, false, tenantPrincipal(tenant), callback),
			"db.TxManager.Run",
		)
	}

	for {
		var n int64

		err := run(func(tx pgx.Tx) error {
			_, err := tx.Exec(ctx, `SELECT set_config('energy.keep_hours', 'on', true)`)
			if err != nil {
				return apperr.Wrap(err, "select set_config")
			}

			tag, err := tx.Exec(
				ctx,
				`DELETE FROM energy.ref_power_samples WHERE ctid = ANY (ARRAY(
					SELECT ctid FROM energy.ref_power_samples WHERE observed_at < $1 LIMIT $2))`,
				samplesBefore,
				sweepBatch,
			)
			n = tag.RowsAffected()

			return apperr.Wrap(err, "delete energy.ref_power_samples")
		})
		out.Samples += n

		if err != nil {
			return out, err
		}

		if n < sweepBatch {
			break
		}
	}

	err := run(func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM energy.power_hours WHERE hour < $1`, hoursBefore)
		out.Hours = tag.RowsAffected()

		return apperr.Wrap(err, "delete energy.power_hours")
	})

	return out, err
}

// tenantPrincipal is the principal of a sweep: the tenant alone, for row-level security.
func tenantPrincipal(tenant uuid.UUID) *ops.Principal {
	return &ops.Principal{
		TenantID:          tenant,
		Principal:         authz.Principal{Role: "", Permissions: nil, ClientRole: ""},
		MembershipID:      uuid.UUID{},
		UserID:            uuid.UUID{},
		OrgID:             uuid.UUID{},
		ScopeVersion:      0,
		Scopes:            nil,
		Employment:        "",
		Timezone:          "",
		SessionsRevokedAt: nil,
		IssuerHost:        "",
	}
}
