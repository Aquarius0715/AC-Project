package assets

import (
	"context"
	"errors"
	"sort"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/pradita/ac-project/service/api/internal/modules/monitoring"
	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/platform/authz"
)

// UnitUsage is implemented by modules whose records block physical deletion of a unit (contracts, jobs, IoT).
type UnitUsage interface {
	UnitInUse(ctx context.Context, c *ops.Call, unit uuid.UUID) (bool, error)
}

// UnitActivity is implemented by modules whose active records block units.archive (D05: active job, device binding or
// operation, restriction, command or run, unexpired contract).
type UnitActivity interface {
	UnitActive(ctx context.Context, c *ops.Call, unit uuid.UUID) (bool, error)
}

// OrgActivity is implemented by modules whose active records block customer deactivation (D05).
type OrgActivity interface {
	OrgActive(ctx context.Context, c *ops.Call, org uuid.UUID) (bool, error)
}

// PolicyReader is what Assets needs from Monitoring for units.setAlertPolicies.
type PolicyReader interface {
	Owners(
		ctx context.Context,
		c *ops.Call,
		ids []uuid.UUID,
	) (map[uuid.UUID]monitoring.PolicyOwner, error)
}

// DeleteInput is units.delete input.
type DeleteInput = ArchiveInput

// DeletedResource is DeletedResource of service-contracts.ts.
type DeletedResource struct {
	ID      uuid.UUID `json:"id"`
	Deleted bool      `json:"deleted"`
}

// unitsDelete physically deletes a unit that was never linked to contracts, jobs or IoT (DD-A02); otherwise CONFLICT
// (archive it instead).
//
//	@Summary		units.delete (write)
//	@ID				units.delete
//	@Description	Authorization: admin:asset.write
//	@Description	Validation: D01; input constraints in the corresponding DD; expectedVersion required for updates
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-A02
//	@Tags			units
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key		header		string	true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			X-Expected-Version	header		integer	true	"all: required (target units, read units.get)"
//	@Param			id					path		string	true	"input field id"
//	@Param			reason				query		string	false	"input field reason"
//	@Success		200					{object}	ops.Envelope{data=DeletedResource}
//	@Failure		401					{object}	apperr.DomainError	"UNAUTHENTICATED"
//	@Failure		403					{object}	apperr.DomainError	"FORBIDDEN"
//	@Failure		404					{object}	apperr.DomainError	"NOT_FOUND"
//	@Failure		409					{object}	apperr.DomainError	"CONFLICT / OFFLINE"
//	@Failure		422					{object}	apperr.DomainError	"VALIDATION (fieldErrors)"
//	@Failure		429					{object}	apperr.DomainError	"RATE_LIMITED (retryAfterSeconds)"
//	@Failure		503					{object}	apperr.DomainError	"UNAVAILABLE"
//	@Failure		504					{object}	apperr.DomainError	"TIMEOUT"
//	@Security		BearerAuth
//	@Router			/v1/units/{id} [delete]
func (m *Module) unitsDelete(
	ctx context.Context,
	call *ops.Call,
	input *DeleteInput,
) (DeletedResource, error) {
	return m.deleteUnit(ctx, call, "units.delete", input)
}

// deleteUnit physically deletes a unit at the expected version unless a module still holds records of it
// (UnitUsage: CONFLICT error.unitInUse); action names the operation in the audit log.
func (m *Module) deleteUnit(
	ctx context.Context,
	call *ops.Call,
	action string,
	input *DeleteInput,
) (DeletedResource, error) {
	var version int

	err := call.Tx.QueryRow(ctx, `SELECT version FROM assets.units WHERE id = $1 FOR UPDATE`, input.ID).
		Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return DeletedResource{}, notFound()
	}

	if err != nil {
		return DeletedResource{}, apperr.Wrap(err, "select assets.units")
	}

	if version != *call.ExpectedVersion {
		return DeletedResource{}, conflict(apperr.KeyVersionConflict)
	}

	for _, u := range m.Usage {
		busy, err := u.UnitInUse(ctx, call, input.ID)
		if err != nil {
			return DeletedResource{}, apperr.Wrap(err, "assets.UnitUsage.UnitInUse")
		}

		if busy {
			return DeletedResource{}, conflict("error.unitInUse")
		}
	}

	_, execErr := call.Tx.Exec(
		ctx,
		`DELETE FROM assets.unit_alert_policies WHERE unit_id = $1`,
		input.ID,
	)
	if execErr != nil {
		return DeletedResource{}, apperr.Wrap(execErr, "delete assets.unit_alert_policies")
	}

	_, execErr = call.Tx.Exec(ctx, `DELETE FROM assets.units WHERE id = $1`, input.ID)
	if execErr != nil {
		return DeletedResource{}, apperr.Wrap(execErr, "delete assets.units")
	}

	call.Emit(
		ops.Event{
			AggregateType: kindUnit,
			AggregateID:   input.ID,
			Type:          "UnitDeleted",
			Payload:       nil,
		},
	)
	call.Audit(
		ops.AuditEntry{
			Action:          action,
			TargetKind:      kindUnit,
			TargetID:        input.ID.String(),
			PreviousVersion: call.ExpectedVersion,
			Reason:          input.Reason, NextVersion: nil, Result: "", Before: nil, After: nil,
		},
	)

	return DeletedResource{ID: input.ID, Deleted: true}, nil
}

// SetPoliciesInput is units.setAlertPolicies input.
type SetPoliciesInput struct {
	UnitID         uuid.UUID   `json:"unitId"`
	AlertPolicyIDs []uuid.UUID `json:"alertPolicyIds"`
}

// Validate implements ops.Validator.
func (in *SetPoliciesInput) Validate() map[string]string {
	fieldErrs := map[string]string{}
	if in.UnitID == uuid.Nil {
		fieldErrs["unitId"] = apperr.KeyRequired
	}

	if in.AlertPolicyIDs == nil {
		fieldErrs["alertPolicyIds"] = apperr.KeyRequired
	}

	seen := map[uuid.UUID]bool{}
	for _, id := range in.AlertPolicyIDs {
		if seen[id] {
			fieldErrs["alertPolicyIds"] = apperr.KeyDuplicate
		}

		seen[id] = true
	}

	return fieldErrs
}

// unitsSetAlertPolicies replaces the unit's attached policies (IR108: only alert policies of the unit's customer;
// the default policy is implicit and cannot be listed or removed).
//
//	@Summary		units.setAlertPolicies (write)
//	@ID				units.setAlertPolicies
//	@Description	Authorization: client:self-customer:own-customer-policies | admin:asset.write | \
//	@Description	admin:alert.policy.write
//	@Description	Validation: D01; input constraints in the corresponding DD; expectedVersion required for updates; \
//	@Description	IR108 only policies of the unit customer; the default policy is implicit and cannot be listed or \
//	@Description	removed
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-C03, DD-C15, DD-A02
//	@Tags			units
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key		header		string				true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			X-Expected-Version	header		integer				true	"all: required (target units, read units.get)"
//	@Param			unitId				path		string				true	"input field unitId"
//	@Param			request				body		SetPoliciesInput	true	"input; the path parameters come from the route"
//	@Success		200					{object}	ops.Envelope{data=ACUnit}
//	@Failure		401					{object}	apperr.DomainError	"UNAUTHENTICATED"
//	@Failure		403					{object}	apperr.DomainError	"FORBIDDEN"
//	@Failure		404					{object}	apperr.DomainError	"NOT_FOUND"
//	@Failure		409					{object}	apperr.DomainError	"CONFLICT / OFFLINE"
//	@Failure		422					{object}	apperr.DomainError	"VALIDATION (fieldErrors)"
//	@Failure		429					{object}	apperr.DomainError	"RATE_LIMITED (retryAfterSeconds)"
//	@Failure		503					{object}	apperr.DomainError	"UNAVAILABLE"
//	@Failure		504					{object}	apperr.DomainError	"TIMEOUT"
//	@Security		BearerAuth
//	@Router			/v1/units/{unitId}/alert-policies [put]
func (m *Module) unitsSetAlertPolicies(
	ctx context.Context,
	c *ops.Call,
	in *SetPoliciesInput,
) (ACUnit, error) {
	u, err := m.unitsSetAlertPoliciesUnit(ctx, c, in)

	return u.ACUnit, err
}

// unitsSetAlertPoliciesUnit is unitsSetAlertPolicies answering the unit with its summary fields.
func (m *Module) unitsSetAlertPoliciesUnit(
	ctx context.Context,
	call *ops.Call,
	input *SetPoliciesInput,
) (Unit, error) {
	var (
		org        uuid.UUID
		customerID *uuid.UUID
	)

	err := call.Tx.QueryRow(ctx, `SELECT u.customer_org_id, (SELECT id FROM assets.customers WHERE organization_id =
		u.customer_org_id)
		FROM assets.units u WHERE u.id = $1 AND NOT u.archived FOR UPDATE`, input.UnitID).
		Scan(&org, &customerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Unit{}, notFound()
	}

	if err != nil {
		return Unit{}, apperr.Wrap(err, "select assets.units")
	}

	if call.Principal.Role == authz.RoleClient && org != call.Principal.OrgID {
		return Unit{}, notFound()
	}

	err = m.customerPolicies(ctx, call, customerID, input.AlertPolicyIDs)
	if err != nil {
		return Unit{}, err
	}

	var version int

	err = call.Tx.QueryRow(ctx, `UPDATE assets.units SET version = version + 1, updated_at = platform.app_now() WHERE id =
		$1
		AND version = $2 RETURNING version`,
		input.UnitID, *call.ExpectedVersion).
		Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return Unit{}, conflict(apperr.KeyVersionConflict)
	}

	if err != nil {
		return Unit{}, apperr.Wrap(err, "update assets.units")
	}

	err = replacePolicies(ctx, call, input.UnitID, input.AlertPolicyIDs)
	if err != nil {
		return Unit{}, err
	}

	call.Emit(
		ops.Event{
			AggregateType: kindUnit,
			AggregateID:   input.UnitID,
			Type:          eventUnitChanged,
			Payload:       nil,
		},
	)
	call.Audit(
		ops.AuditEntry{
			Action:          "units.setAlertPolicies",
			TargetKind:      kindUnit,
			TargetID:        input.UnitID.String(),
			PreviousVersion: call.ExpectedVersion,
			NextVersion:     &version, Reason: "", Result: "", Before: nil, After: nil,
		},
	)

	return m.load(ctx, call, input.UnitID)
}

// customerPolicies requires the policies to be alert policies of the unit's customer (IR108, IR120 item 8): the
// default policy is implicit, and another customer's policy is not found.
func (m *Module) customerPolicies(
	ctx context.Context,
	call *ops.Call,
	customerID *uuid.UUID,
	ids []uuid.UUID,
) error {
	owners, err := m.Policies.Owners(ctx, call, ids)
	if err != nil {
		return apperr.Wrap(err, "assets.PolicyReader.Owners")
	}

	for _, id := range ids {
		owner, found := owners[id]
		switch { // IR108 / IR120 item 8
		case found && owner.Kind != "alert":
			return apperr.Fields(
				map[string]string{"alertPolicyIds": "error.defaultPolicyImplicit"},
			)
		case !found || owner.CustomerID == nil || customerID == nil || *owner.CustomerID != *customerID:
			return apperr.E(apperr.NotFound, apperr.KeyNotFound)
		}
	}

	return nil
}

// replacePolicies makes the policies the unit's attached ones, adding the new ones in ID order.
func replacePolicies(
	ctx context.Context,
	call *ops.Call,
	unit uuid.UUID,
	policies []uuid.UUID,
) error {
	_, execErr := call.Tx.Exec(
		ctx,
		`DELETE FROM assets.unit_alert_policies WHERE unit_id = $1 AND NOT (policy_id = ANY($2))`,
		unit,
		policies,
	)
	if execErr != nil {
		return apperr.Wrap(execErr, "delete assets.unit_alert_policies")
	}

	ids := append([]uuid.UUID(nil), policies...)
	sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })

	for _, policyID := range ids {
		_, err := call.Tx.Exec(
			ctx,
			`INSERT INTO assets.unit_alert_policies (tenant_id, unit_id, policy_id) VALUES
				(current_setting('app.tenant_id')::uuid, $1, $2)
			ON CONFLICT DO NOTHING`,
			unit,
			policyID,
		)
		if err != nil {
			return apperr.Wrap(err, "insert assets.unit_alert_policies")
		}
	}

	return nil
}
