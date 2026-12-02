package assets

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/platform/authz"
)

// The client's own structure (DEC-113, IR929): a customer owner adds and removes its properties, floors, rooms and
// air conditioners. The inputs leave out what HQ keeps (the map pin, access instructions, service scope, warranty,
// IoT model, install state), so a client write never overwrites HQ's values. Control still needs an installation
// request and a contract: a unit the client adds has no device.

// LocationRequests is implemented by Maintenance: a submitted installation request names the location.
type LocationRequests interface {
	LocationRequested(ctx context.Context, c *ops.Call, kind string, id uuid.UUID) (bool, error)
}

// clientOwner is the client:self-customer:owner rule: only an owner of the customer changes its structure.
func clientOwner(call *ops.Call) error {
	if call.Principal.Role != authz.RoleClient || call.Principal.ClientRole != "owner" {
		return apperr.E(apperr.Forbidden, apperr.KeyForbidden)
	}

	return nil
}

// ownProperty requires an active property of the caller's customer, read with a share lock (IR478); another
// customer's property is NOT_FOUND.
func ownProperty(ctx context.Context, call *ops.Call, id uuid.UUID) error {
	err := call.Tx.QueryRow(ctx, `SELECT 1 FROM assets.properties WHERE id = $1 AND customer_org_id = $2 AND NOT archived
		FOR SHARE`, id, call.Principal.OrgID).
		Scan(new(int))
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound()
	}

	return apperr.Wrap(err, "select assets.properties")
}

// ---- locations.addProperty ----

// AddPropertyInput is locations.addProperty input.
type AddPropertyInput struct {
	Kind    string  `json:"kind"`
	Name    string  `json:"name"`
	Address *string `json:"address"`
}

// Validate implements ops.Validator (DD-C02 field table).
func (in *AddPropertyInput) Validate() map[string]string {
	fieldErrs := map[string]string{}

	in.Name = strings.TrimSpace(in.Name)
	if !validPropertyKind(in.Kind) {
		fieldErrs["kind"] = apperr.KeyInvalid
	}

	if !strLen(in.Name, 1, maxName) {
		fieldErrs[keyName] = apperr.KeyLength
	}

	if in.Address != nil {
		address := strings.TrimSpace(*in.Address)
		if !strLen(address, 0, maxAddress) {
			fieldErrs["address"] = apperr.KeyLength
		}

		in.Address = &address
		if address == "" {
			in.Address = nil
		}
	}

	return fieldErrs
}

// locationsAddProperty serves locations.addProperty.
//
//	@Summary		locations.addProperty (write)
//	@ID				locations.addProperty
//	@Description	Authorization: client:self-customer:owner
//	@Description	Validation: D01; input constraints in the corresponding DD; IR929 name 1–120 characters, unique \
//	@Description	among the customer's properties; address ≤500; the caller's customer must be active
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-C02
//	@Tags			locations
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key	header		string				true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			request			body		AddPropertyInput	true	"input"
//	@Success		200				{object}	ops.Envelope{data=Property}
//	@Failure		401				{object}	apperr.DomainError	"UNAUTHENTICATED"
//	@Failure		403				{object}	apperr.DomainError	"FORBIDDEN"
//	@Failure		404				{object}	apperr.DomainError	"NOT_FOUND"
//	@Failure		409				{object}	apperr.DomainError	"CONFLICT / OFFLINE"
//	@Failure		422				{object}	apperr.DomainError	"VALIDATION (fieldErrors)"
//	@Failure		429				{object}	apperr.DomainError	"RATE_LIMITED (retryAfterSeconds)"
//	@Failure		503				{object}	apperr.DomainError	"UNAVAILABLE"
//	@Failure		504				{object}	apperr.DomainError	"TIMEOUT"
//	@Security		BearerAuth
//	@Router			/v1/locations/properties [post]
func (m *Module) locationsAddProperty(
	ctx context.Context,
	call *ops.Call,
	input *AddPropertyInput,
) (Property, error) {
	err := clientOwner(call)
	if err != nil {
		return Property{}, err
	}

	return m.createProperty(ctx, call, "locations.addProperty", &PropertySave{
		ID:                   nil,
		CustomerOrgID:        call.Principal.OrgID,
		Kind:                 input.Kind,
		Name:                 input.Name,
		Address:              input.Address,
		AccessInstructions:   nil,
		Location:             nil,
		GeofenceRadiusMeters: nil,
	})
}

// ---- locations.addSpace ----

// AddSpaceInput is locations.addSpace input.
type AddSpaceInput struct {
	PropertyID    uuid.UUID  `json:"propertyId"`
	ParentSpaceID *uuid.UUID `json:"parentSpaceId"`
	Kind          string     `json:"kind"`
	Name          string     `json:"name"`
}

// Validate implements ops.Validator (DD-C02 field table).
func (in *AddSpaceInput) Validate() map[string]string {
	fieldErrs := map[string]string{}

	in.Name = strings.TrimSpace(in.Name)
	if in.PropertyID == uuid.Nil {
		fieldErrs[keyPropertyID] = apperr.KeyRequired
	}

	if !validSpaceKind(in.Kind) {
		fieldErrs["kind"] = apperr.KeyInvalid
	}

	if !strLen(in.Name, 1, maxName) {
		fieldErrs[keyName] = apperr.KeyLength
	}

	return fieldErrs
}

// locationsAddSpace serves locations.addSpace.
//
//	@Summary		locations.addSpace (write)
//	@ID				locations.addSpace
//	@Description	Authorization: client:self-customer:owner
//	@Description	Validation: D01; input constraints in the corresponding DD; IR929 property of the caller's customer \
//	@Description	and not archived; parent a space of the same property; name 1–120 characters, unique among siblings
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-C02
//	@Tags			locations
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key	header		string			true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			request			body		AddSpaceInput	true	"input"
//	@Success		200				{object}	ops.Envelope{data=Space}
//	@Failure		401				{object}	apperr.DomainError	"UNAUTHENTICATED"
//	@Failure		403				{object}	apperr.DomainError	"FORBIDDEN"
//	@Failure		404				{object}	apperr.DomainError	"NOT_FOUND"
//	@Failure		409				{object}	apperr.DomainError	"CONFLICT / OFFLINE"
//	@Failure		422				{object}	apperr.DomainError	"VALIDATION (fieldErrors)"
//	@Failure		429				{object}	apperr.DomainError	"RATE_LIMITED (retryAfterSeconds)"
//	@Failure		503				{object}	apperr.DomainError	"UNAVAILABLE"
//	@Failure		504				{object}	apperr.DomainError	"TIMEOUT"
//	@Security		BearerAuth
//	@Router			/v1/locations/spaces [post]
func (m *Module) locationsAddSpace(
	ctx context.Context,
	call *ops.Call,
	input *AddSpaceInput,
) (Space, error) {
	err := clientOwner(call)
	if err != nil {
		return Space{}, err
	}

	err = ownProperty(ctx, call, input.PropertyID)
	if err != nil {
		return Space{}, err
	}

	err = m.checkParent(ctx, call, nil, input.PropertyID, input.ParentSpaceID)
	if err != nil {
		return Space{}, err
	}

	return createSpace(ctx, call, "locations.addSpace", &SpaceSave{
		ID:            nil,
		PropertyID:    input.PropertyID,
		ParentSpaceID: input.ParentSpaceID,
		Kind:          input.Kind,
		Name:          input.Name,
	})
}

// ---- locations.addUnit ----

// AddUnitInput is locations.addUnit input.
type AddUnitInput struct {
	PropertyID  uuid.UUID  `json:"propertyId"`
	SpaceID     *uuid.UUID `json:"spaceId"`
	DisplayName string     `json:"displayName"`
	ModelID     uuid.UUID  `json:"modelId"`
}

// Validate implements ops.Validator (DD-C02 field table).
func (in *AddUnitInput) Validate() map[string]string {
	fieldErrs := map[string]string{}

	in.DisplayName = strings.TrimSpace(in.DisplayName)
	if in.PropertyID == uuid.Nil {
		fieldErrs[keyPropertyID] = apperr.KeyRequired
	}

	if in.ModelID == uuid.Nil {
		fieldErrs[keyModelID] = apperr.KeyRequired
	}

	if !strLen(in.DisplayName, 1, maxName) {
		fieldErrs["displayName"] = apperr.KeyLength
	}

	return fieldErrs
}

// locationsAddUnit serves locations.addUnit: an installed split unit with the whole service scope, no installation
// date, warranty or IoT model (HQ sets those in its unit register).
//
//	@Summary		locations.addUnit (write)
//	@ID				locations.addUnit
//	@Description	Authorization: client:self-customer:owner
//	@Description	Validation: D01; input constraints in the corresponding DD; IR929 property and space of the caller's \
//	@Description	customer and not archived; model in the register; name 1–120 characters, unique among siblings; an \
//	@Description	installed unit without IoT
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-C02
//	@Tags			locations
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key	header		string			true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			request			body		AddUnitInput	true	"input"
//	@Success		200				{object}	ops.Envelope{data=ACUnit}
//	@Failure		401				{object}	apperr.DomainError	"UNAUTHENTICATED"
//	@Failure		403				{object}	apperr.DomainError	"FORBIDDEN"
//	@Failure		404				{object}	apperr.DomainError	"NOT_FOUND"
//	@Failure		409				{object}	apperr.DomainError	"CONFLICT / OFFLINE"
//	@Failure		422				{object}	apperr.DomainError	"VALIDATION (fieldErrors)"
//	@Failure		429				{object}	apperr.DomainError	"RATE_LIMITED (retryAfterSeconds)"
//	@Failure		503				{object}	apperr.DomainError	"UNAVAILABLE"
//	@Failure		504				{object}	apperr.DomainError	"TIMEOUT"
//	@Security		BearerAuth
//	@Router			/v1/locations/units [post]
func (m *Module) locationsAddUnit(
	ctx context.Context,
	call *ops.Call,
	input *AddUnitInput,
) (ACUnit, error) {
	err := clientOwner(call)
	if err != nil {
		return ACUnit{}, err
	}

	err = ownProperty(ctx, call, input.PropertyID)
	if err != nil {
		return ACUnit{}, err
	}

	installed := installInstalled
	save := &UnitSave{
		ID:             nil,
		CustomerOrgID:  call.Principal.OrgID,
		PropertyID:     input.PropertyID,
		SpaceID:        input.SpaceID,
		DisplayName:    input.DisplayName,
		ModelID:        input.ModelID,
		IoTModelID:     nil,
		Type:           "split",
		InstallState:   &installed,
		InstalledAt:    nil,
		ServiceScope:   []string{"indoor", "outdoor", "electrical"},
		ChangeReason:   nil,
		WarrantyEndsAt: nil,
		warranty:       nil,
		warrantySet:    false,
	}

	models, err := m.unitPlace(ctx, call, save)
	if err != nil {
		return ACUnit{}, err
	}

	unit, err := m.addUnit(ctx, call, "locations.addUnit", save, models)

	return unit.ACUnit, err
}

// ---- locations.remove ----

// RemoveInput is locations.remove input.
type RemoveInput struct {
	Target struct {
		Kind string    `json:"kind"`
		ID   uuid.UUID `json:"id"`
	} `json:"target"`
}

// Validate implements ops.Validator.
func (in *RemoveInput) Validate() map[string]string {
	fieldErrs := map[string]string{}
	if in.Target.Kind != kindProperty && in.Target.Kind != kindSpace && in.Target.Kind != kindUnit {
		fieldErrs["target.kind"] = apperr.KeyInvalid
	}

	if in.Target.ID == uuid.Nil {
		fieldErrs["target.id"] = apperr.KeyRequired
	}

	return fieldErrs
}

// removeReason is the audit reason of a client's removal.
const removeReason = "removed by the customer"

// locationsRemove serves locations.remove: a property or space is archived while it holds no unit or child space,
// a unit is deleted while no module holds records of it (contract, job, IoT), and nothing named by a submitted
// installation request is removed.
//
//	@Summary		locations.remove (write)
//	@ID				locations.remove
//	@Description	Authorization: client:self-customer:owner
//	@Description	Validation: D01; input constraints in the corresponding DD; expectedVersion required for updates; \
//	@Description	IR929 the caller's customer only; a property or space with units or child spaces is CONFLICT \
//	@Description	error.notEmpty; a unit with any contract, job, IoT or telemetry history is CONFLICT error.unitInUse; \
//	@Description	a location named by an open installation request is CONFLICT error.locationRequested
//	@Description	Recovery: D04: call writes.getResult with the key, then retry the same intent
//	@Description	Design: DD-C02
//	@Tags			locations
//	@Accept			json
//	@Produce		json
//	@Param			Idempotency-Key		header		string	true	"D04: the same key replays the stored response; another body for the same key is CONFLICT"
//	@Param			X-Expected-Version	header		integer	true	"all: required (target property|space|unit, read properties.list;spaces.list;units.get)"
//	@Param			target.kind			path		string	true	"input field target.kind"
//	@Param			target.id			path		string	true	"input field target.id"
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
//	@Router			/v1/locations/{target.kind}/{target.id} [delete]
func (m *Module) locationsRemove(
	ctx context.Context,
	call *ops.Call,
	input *RemoveInput,
) (DeletedResource, error) {
	err := clientOwner(call)
	if err != nil {
		return DeletedResource{}, err
	}

	kind, id := input.Target.Kind, input.Target.ID
	target := renameTargetOf(kind)

	var visible bool

	err = call.Tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM "+target.table+" WHERE id = $1 AND NOT archived AND "+
		target.org+" = $2)", id, call.Principal.OrgID).
		Scan(&visible)
	if err != nil {
		return DeletedResource{}, apperr.Wrap(err, "select exists (locationsRemove)")
	}

	if !visible {
		return DeletedResource{}, notFound()
	}

	requested, err := m.Requests.LocationRequested(ctx, call, kind, id)
	if err != nil {
		return DeletedResource{}, apperr.Wrap(err, "assets.LocationRequests.LocationRequested")
	}

	if requested {
		return DeletedResource{}, conflict("error.locationRequested")
	}

	archive := ArchiveInput{ID: id, Reason: removeReason}

	switch kind {
	case kindProperty:
		_, err = m.archive(
			"locations.remove",
			kindProperty,
			tableProperties,
			propertyBusySQL,
		)(
			ctx,
			call,
			&archive,
		)
	case kindSpace:
		_, err = m.archive(
			"locations.remove",
			kindSpace,
			tableSpaces,
			spaceBusySQL,
		)(
			ctx,
			call,
			&archive,
		)
	default:
		_, err = m.deleteUnit(ctx, call, "locations.remove", &archive)
	}

	if err != nil {
		return DeletedResource{}, err
	}

	return DeletedResource{ID: id, Deleted: true}, nil
}
