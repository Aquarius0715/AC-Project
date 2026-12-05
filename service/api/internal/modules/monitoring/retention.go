package monitoring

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

// ReadingRetention is how long the sensor readings (monitoring.measurements) are kept (IR1023, decided 2026-12-05):
// 35 days, the longest period a chart shows (maxSeriesRange). The energy module keeps its own copy of the minute power
// samples for a year (energy.SampleRetention): the readings' capture sends inserts only, so their delete leaves it.
const ReadingRetention = 35 * 24 * time.Hour

// sweepBatch is how many readings one transaction deletes, so a first sweep of a large table holds no long lock.
const sweepBatch = 50_000

// SweepReadings deletes, in every tenant, the readings observed before now - ReadingRetention, cut on the hour, in
// batches of their own transactions. It returns how many it deleted.
func SweepReadings(ctx context.Context, txm *db.TxManager, now time.Time) (int64, error) {
	rows, err := txm.Writer.Query(ctx, `SELECT id FROM platform.tenants ORDER BY id`)
	if err != nil {
		return 0, apperr.Wrap(err, "select platform.tenants")
	}

	tenants, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return 0, apperr.Wrap(err, "select platform.tenants")
	}

	before := now.Add(-ReadingRetention).Truncate(time.Hour)

	var total int64

	for _, tenant := range tenants {
		for {
			var n int64

			err := txm.Run(ctx, false, sweepPrincipal(tenant), func(tx pgx.Tx) error {
				tag, err := tx.Exec(
					ctx,
					// by the primary key: a ctid names a row only within its partition
					`DELETE FROM monitoring.measurements m USING (
						SELECT sensor_id, observed_at, sequence FROM monitoring.measurements WHERE observed_at < $1 LIMIT $2
					) old
					WHERE m.sensor_id = old.sensor_id AND m.observed_at = old.observed_at AND m.sequence = old.sequence`,
					before,
					sweepBatch,
				)
				n = tag.RowsAffected()

				return apperr.Wrap(err, "delete monitoring.measurements")
			})
			total += n

			if err != nil {
				return total, apperr.Wrap(err, "db.TxManager.Run")
			}

			if n < sweepBatch {
				break
			}
		}
	}

	return total, nil
}

// sweepPrincipal is the principal of a sweep: the tenant alone, for row-level security.
func sweepPrincipal(tenant uuid.UUID) *ops.Principal {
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
