package server

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/modules/assets"
	"github.com/pradita/ac-project/service/api/internal/modules/devices"
	"github.com/pradita/ac-project/service/api/internal/modules/maintenance"
	"github.com/pradita/ac-project/service/api/internal/modules/monitoring"
	"github.com/pradita/ac-project/service/api/internal/modules/restrictions"
	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/platform/events"
)

// Cross-domain adapters (IR193): what maintenance, billing and restrictions need from equipment, and what billing
// needs from maintenance. Each method delegates to an internal query of the owner — in the caller's transaction when
// this process serves the owner's domain, over HTTP otherwise, directly for the worker — and registerCrossDomain
// binds the owner-side handlers, which call the owning module. Equipment's own modules keep calling assets directly.

// equipmentView is the equipment domain as other domains see it.
type equipmentView struct {
	am     *assets.Module
	alerts monitoring.Alerts
	tel    monitoring.Telemetry
	models devices.Models
}

type unitIn struct {
	UnitID uuid.UUID `json:"unitId"`
}

type unitsIn struct {
	UnitIDs []uuid.UUID `json:"unitIds"`
}

type orgIn struct {
	OrgID uuid.UUID `json:"orgId"`
}

type orgsIn struct {
	OrgIDs []uuid.UUID `json:"orgIds"`
}

type customerIn struct {
	CustomerID uuid.UUID `json:"customerId"`
}

type propertyIn struct {
	PropertyID uuid.UUID `json:"propertyId"`
}

type briefIn struct {
	CustomerID *uuid.UUID `json:"customerId"`
	PropertyID *uuid.UUID `json:"propertyId"`
	SpaceID    *uuid.UUID `json:"spaceId"`
	UnitID     *uuid.UUID `json:"unitId"`
}

type runHoursIn struct {
	UnitID uuid.UUID  `json:"unitId"`
	Since  *time.Time `json:"since"`
}

// unitInstallOut is the install state and the model of a unit.
type unitInstallOut struct {
	State   string    `json:"state"`
	ModelID uuid.UUID `json:"modelId"`
}

type unitStateOut struct {
	OrgID    uuid.UUID `json:"orgId"`
	Archived bool      `json:"archived"`
	Found    bool      `json:"found"`
}

type idFound struct {
	ID    uuid.UUID `json:"id"`
	Found bool      `json:"found"`
}

type customerStateOut struct {
	OrgID  uuid.UUID `json:"orgId"`
	Active bool      `json:"active"`
	Found  bool      `json:"found"`
}

type unitServiceOut struct {
	OrgID      uuid.UUID `json:"orgId"`
	PropertyID uuid.UUID `json:"propertyId"`
	Scope      []string  `json:"scope"`
}

type siteOut struct {
	Address *string  `json:"address"`
	Scope   []string `json:"scope"`
}

type siteLocationOut struct {
	Location maintenance.SitePoint `json:"location"`
	Found    bool                  `json:"found"`
}

type targetOut struct {
	Caps  restrictions.UnitCaps `json:"caps"`
	Found bool                  `json:"found"`
}

type deviceOut struct {
	ID          uuid.UUID `json:"id"`
	Connection  string    `json:"connection"`
	PowerSignal string    `json:"powerSignal"`
	Found       bool      `json:"found"`
}

// Internal query names of the equipment domain.
const (
	qUnitState         = "assets.unitState"
	qUnitInstall       = "assets.unitInstall"
	qInstallSite       = "assets.installSite"
	qUnitsOfProperty   = "assets.unitsOfProperty"
	qOrgOfCustomer     = "assets.orgOfCustomer"
	qUnitsOfOrg        = "assets.unitsOfOrg"
	qUnitService       = "assets.unitService"
	qCustomerProfiles  = "assets.customerProfiles"
	qSiteAddress       = "assets.siteAddress"
	qSiteLocation      = "assets.siteLocation"
	qWarrantyEnd       = "assets.warrantyEnd"
	qBriefUnits        = "assets.briefUnits"
	qCustomerOfOrg     = "assets.customerOfOrg"
	qCustomerState     = "assets.customerState"
	qRestrictionTarget = "assets.restrictionTarget"
	qUnitObservation   = "assets.unitObservation"
	qUnitSeverities    = "monitoring.unitSeverities"
	qRunHours          = "monitoring.runHours"
	qBoundDevice       = "devices.boundDevice"
	qOperationBusy     = "devices.operationBusy"
)

func (v equipmentView) UnitState(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (uuid.UUID, bool, bool, error) {
	r, err := ops.Delegate(ctx, c, qUnitState, unitIn{unit}, v.unitState)

	return r.OrgID, r.Archived, r.Found, apperr.Wrap(err, "delegate assets.unitState")
}

func (v equipmentView) UnitInstall(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (string, uuid.UUID, error) {
	r, err := ops.Delegate(ctx, c, qUnitInstall, unitIn{unit}, v.unitInstall)

	return r.State, r.ModelID, apperr.Wrap(err, "delegate assets.unitInstall")
}

func (v equipmentView) InstallSite(
	ctx context.Context,
	c *ops.Call,
	in maintenance.InstallSiteInput,
) (maintenance.InstallSite, error) {
	r, err := ops.Delegate(ctx, c, qInstallSite, in, v.installSite)

	return r, apperr.Wrap(err, "delegate assets.installSite")
}

func (v equipmentView) UnitsOfProperty(
	ctx context.Context,
	c *ops.Call,
	property uuid.UUID,
) ([]uuid.UUID, error) {
	out, err := ops.Delegate(ctx, c, qUnitsOfProperty, propertyIn{property}, v.unitsOfProperty)

	return out, apperr.Wrap(err, "delegate assets.unitsOfProperty")
}

func (v equipmentView) OrgOfCustomer(
	ctx context.Context,
	c *ops.Call,
	customer uuid.UUID,
) (uuid.UUID, bool, error) {
	r, err := ops.Delegate(ctx, c, qOrgOfCustomer, customerIn{customer}, v.orgOfCustomer)

	return r.ID, r.Found, apperr.Wrap(err, "delegate assets.orgOfCustomer")
}

func (v equipmentView) UnitsOfOrg(
	ctx context.Context,
	c *ops.Call,
	org uuid.UUID,
) ([]uuid.UUID, error) {
	out, err := ops.Delegate(ctx, c, qUnitsOfOrg, orgIn{org}, v.unitsOfOrg)

	return out, apperr.Wrap(err, "delegate assets.unitsOfOrg")
}

func (v equipmentView) UnitService(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (uuid.UUID, uuid.UUID, []string, error) {
	r, err := ops.Delegate(ctx, c, qUnitService, unitIn{unit}, v.unitService)

	return r.OrgID, r.PropertyID, r.Scope, apperr.Wrap(err, "delegate assets.unitService")
}

func (v equipmentView) CustomerProfiles(
	ctx context.Context,
	c *ops.Call,
	orgs []uuid.UUID,
) (map[uuid.UUID][2]string, error) {
	out, err := ops.Delegate(ctx, c, qCustomerProfiles, orgsIn{orgs}, v.customerProfiles)

	return out, apperr.Wrap(err, "delegate assets.customerProfiles")
}

// SiteLocation implements maintenance.SiteAddresses: the pin of the unit's property (DEC-109).
func (v equipmentView) SiteLocation(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (maintenance.SitePoint, bool, error) {
	r, err := ops.Delegate(ctx, c, qSiteLocation, unitIn{unit}, v.siteLocation)

	return r.Location, r.Found, apperr.Wrap(err, "delegate assets.siteLocation")
}

func (v equipmentView) SiteAddress(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (*string, []string, error) {
	r, err := ops.Delegate(ctx, c, qSiteAddress, unitIn{unit}, v.siteAddress)

	return r.Address, r.Scope, apperr.Wrap(err, "delegate assets.siteAddress")
}

func (v equipmentView) WarrantyEnd(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (*time.Time, error) {
	out, err := ops.Delegate(ctx, c, qWarrantyEnd, unitIn{unit}, v.warrantyEnd)

	return out, apperr.Wrap(err, "delegate assets.warrantyEnd")
}

func (v equipmentView) BriefUnits(
	ctx context.Context,
	c *ops.Call,
	customer, property, space, unit *uuid.UUID,
) ([]ops.UnitBrief, error) {
	out, err := ops.Delegate(
		ctx,
		c,
		qBriefUnits,
		briefIn{customer, property, space, unit},
		v.briefUnits,
	)

	return out, apperr.Wrap(err, "delegate assets.briefUnits")
}

func (v equipmentView) CustomerOfOrg(
	ctx context.Context,
	c *ops.Call,
	org uuid.UUID,
) (uuid.UUID, bool, error) {
	r, err := ops.Delegate(ctx, c, qCustomerOfOrg, orgIn{org}, v.customerOfOrg)

	return r.ID, r.Found, apperr.Wrap(err, "delegate assets.customerOfOrg")
}

func (v equipmentView) CustomerState(
	ctx context.Context,
	c *ops.Call,
	customer uuid.UUID,
) (uuid.UUID, bool, bool, error) {
	r, err := ops.Delegate(ctx, c, qCustomerState, customerIn{customer}, v.customerState)

	return r.OrgID, r.Active, r.Found, apperr.Wrap(err, "delegate assets.customerState")
}

func (v equipmentView) RestrictionTarget(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (restrictions.UnitCaps, bool, error) {
	r, err := ops.Delegate(ctx, c, qRestrictionTarget, unitIn{unit}, v.restrictionTarget)

	return r.Caps, r.Found, apperr.Wrap(err, "delegate assets.restrictionTarget")
}

type observationOut struct {
	Observed   []byte     `json:"observed"`
	LastSeenAt *time.Time `json:"lastSeenAt"`
}

func (v equipmentView) Observation(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) ([]byte, *time.Time, error) {
	r, err := ops.Delegate(ctx, c, qUnitObservation, unitIn{unit}, v.observation)

	return r.Observed, r.LastSeenAt, apperr.Wrap(err, "delegate assets.unitObservation")
}

func (v equipmentView) UnitSeverities(
	ctx context.Context,
	c *ops.Call,
	units []uuid.UUID,
) (map[uuid.UUID]string, error) {
	out, err := ops.Delegate(ctx, c, qUnitSeverities, unitsIn{units}, v.unitSeverities)

	return out, apperr.Wrap(err, "delegate monitoring.unitSeverities")
}

func (v equipmentView) RunHours(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
	since *time.Time,
) (*float64, error) {
	out, err := ops.Delegate(ctx, c, qRunHours, runHoursIn{unit, since}, v.runHours)

	return out, apperr.Wrap(err, "delegate monitoring.runHours")
}

func (v equipmentView) BoundDevice(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (uuid.UUID, string, string, bool, error) {
	r, err := ops.Delegate(ctx, c, qBoundDevice, unitIn{unit}, v.boundDevice)

	return r.ID, r.Connection, r.PowerSignal, r.Found, apperr.Wrap(
		err,
		"delegate devices.boundDevice",
	)
}

func (v equipmentView) OperationBusy(
	ctx context.Context,
	c *ops.Call,
	unit uuid.UUID,
) (bool, error) {
	out, err := ops.Delegate(ctx, c, qOperationBusy, unitIn{unit}, v.operationBusy)

	return out, apperr.Wrap(err, "delegate devices.operationBusy")
}

func (v equipmentView) unitState(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (unitStateOut, error) {
	org, archived, found, err := v.am.UnitState(ctx, c, in.UnitID)

	return unitStateOut{org, archived, found}, apperr.Wrap(err, "assets.Module.UnitState")
}

func (v equipmentView) unitInstall(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (unitInstallOut, error) {
	state, model, err := v.am.UnitInstall(ctx, c, in.UnitID)

	return unitInstallOut{state, model}, apperr.Wrap(err, "assets.Module.UnitInstall")
}

func (v equipmentView) installSite(
	ctx context.Context,
	call *ops.Call,
	input *maintenance.InstallSiteInput,
) (maintenance.InstallSite, error) {
	org, archived, found, spaceOK, err := v.am.PropertySite(
		ctx,
		call,
		input.PropertyID,
		input.SpaceID,
	)
	if err != nil {
		return maintenance.InstallSite{}, apperr.Wrap(err, "assets.Module.PropertySite")
	}

	site := maintenance.InstallSite{
		OrgID:    org,
		Found:    found,
		Archived: archived,
		SpaceOK:  spaceOK,
		ModelOK:  true,
		UnitsOK:  true,
	}

	if len(input.UnitIDs) > 0 {
		site.UnitsOK, err = v.am.UnitsAtSite(
			ctx,
			call,
			input.PropertyID,
			input.SpaceID,
			input.UnitIDs,
		)
		if err != nil {
			return maintenance.InstallSite{}, apperr.Wrap(err, "assets.Module.UnitsAtSite")
		}
	}

	if input.ModelID != nil {
		_, site.ModelOK, err = v.models.CurrentVersion(ctx, call, *input.ModelID)
		if err != nil {
			return maintenance.InstallSite{}, apperr.Wrap(err, "devices.Models.CurrentVersion")
		}
	}

	return site, nil
}

func (v equipmentView) unitsOfProperty(
	ctx context.Context,
	c *ops.Call,
	in *propertyIn,
) ([]uuid.UUID, error) {
	out, err := v.am.UnitsOfProperty(ctx, c, in.PropertyID)

	return out, apperr.Wrap(err, "assets.Module.UnitsOfProperty")
}

func (v equipmentView) orgOfCustomer(
	ctx context.Context,
	c *ops.Call,
	in *customerIn,
) (idFound, error) {
	id, found, err := v.am.OrgOfCustomer(ctx, c, in.CustomerID)

	return idFound{id, found}, apperr.Wrap(err, "assets.Module.OrgOfCustomer")
}

func (v equipmentView) unitsOfOrg(
	ctx context.Context,
	c *ops.Call,
	in *orgIn,
) ([]uuid.UUID, error) {
	out, err := v.am.UnitsOfOrg(ctx, c, in.OrgID)

	return out, apperr.Wrap(err, "assets.Module.UnitsOfOrg")
}

func (v equipmentView) unitService(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (unitServiceOut, error) {
	org, prop, scope, err := v.am.UnitService(ctx, c, in.UnitID)

	return unitServiceOut{org, prop, scope}, apperr.Wrap(err, "assets.Module.UnitService")
}

func (v equipmentView) customerProfiles(
	ctx context.Context,
	c *ops.Call,
	in *orgsIn,
) (map[uuid.UUID][2]string, error) {
	out, err := v.am.CustomerProfiles(ctx, c, in.OrgIDs)

	return out, apperr.Wrap(err, "assets.Module.CustomerProfiles")
}

func (v equipmentView) siteLocation(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (siteLocationOut, error) {
	pin, found, err := v.am.SiteLocation(ctx, c, in.UnitID)

	return siteLocationOut{
		Location: maintenance.SitePoint{Latitude: pin.Latitude, Longitude: pin.Longitude},
		Found:    found,
	}, apperr.Wrap(err, "assets.Module.SiteLocation")
}

func (v equipmentView) siteAddress(ctx context.Context, c *ops.Call, in *unitIn) (siteOut, error) {
	addr, scope, err := v.am.SiteAddress(ctx, c, in.UnitID)

	return siteOut{addr, scope}, apperr.Wrap(err, "assets.Module.SiteAddress")
}

func (v equipmentView) warrantyEnd(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (*time.Time, error) {
	out, err := v.am.WarrantyEnd(ctx, c, in.UnitID)

	return out, apperr.Wrap(err, "assets.Module.WarrantyEnd")
}

func (v equipmentView) briefUnits(
	ctx context.Context,
	c *ops.Call,
	in *briefIn,
) ([]ops.UnitBrief, error) {
	out, err := v.am.BriefUnits(ctx, c, in.CustomerID, in.PropertyID, in.SpaceID, in.UnitID)

	return out, apperr.Wrap(err, "assets.Module.BriefUnits")
}

func (v equipmentView) customerOfOrg(ctx context.Context, c *ops.Call, in *orgIn) (idFound, error) {
	id, found, err := v.am.CustomerOfOrg(ctx, c, in.OrgID)

	return idFound{id, found}, apperr.Wrap(err, "assets.Module.CustomerOfOrg")
}

func (v equipmentView) customerState(
	ctx context.Context,
	c *ops.Call,
	in *customerIn,
) (customerStateOut, error) {
	org, active, found, err := v.am.CustomerState(ctx, c, in.CustomerID)

	return customerStateOut{org, active, found}, apperr.Wrap(err, "assets.Module.CustomerState")
}

func (v equipmentView) restrictionTarget(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (targetOut, error) {
	caps, found, err := restrictionTargets{v.am}.RestrictionTarget(ctx, c, in.UnitID)

	return targetOut{caps, found}, err
}

func (equipmentView) observation(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (observationOut, error) {
	var r observationOut

	err := c.Tx.QueryRow(ctx, `SELECT observed_restriction, last_seen_at FROM assets.units WHERE id = $1`, in.UnitID).
		Scan(&r.Observed, &r.LastSeenAt)

	return r, apperr.Wrap(err, "select assets.units")
}

func (v equipmentView) unitSeverities(
	ctx context.Context,
	c *ops.Call,
	in *unitsIn,
) (map[uuid.UUID]string, error) {
	out, err := v.alerts.UnitSeverities(ctx, c, in.UnitIDs)

	return out, apperr.Wrap(err, "monitoring.Alerts.UnitSeverities")
}

func (v equipmentView) runHours(
	ctx context.Context,
	c *ops.Call,
	in *runHoursIn,
) (*float64, error) {
	out, err := v.tel.RunHours(ctx, c, in.UnitID, in.Since)

	return out, apperr.Wrap(err, "monitoring.Telemetry.RunHours")
}

func (v equipmentView) boundDevice(
	ctx context.Context,
	c *ops.Call,
	in *unitIn,
) (deviceOut, error) {
	id, conn, signal, found, err := v.models.BoundDevice(ctx, c, in.UnitID)

	return deviceOut{id, conn, signal, found}, apperr.Wrap(err, "devices.Models.BoundDevice")
}

func (v equipmentView) operationBusy(ctx context.Context, c *ops.Call, in *unitIn) (bool, error) {
	out, err := v.models.OperationBusy(ctx, c, in.UnitID)

	return out, apperr.Wrap(err, "devices.Models.OperationBusy")
}

// maintenanceView is the maintenance domain as billing sees it (payouts).
type maintenanceView struct {
	src maintenance.PayoutSource
}

type acceptedIn struct {
	From time.Time `json:"from"`
	To   time.Time `json:"to"`
}

type rateIn struct {
	ContractorOrgID uuid.UUID `json:"contractorOrgId"`
	At              time.Time `json:"at"`
}

type rateOut struct {
	Lines    map[string]int64 `json:"lines"`
	Currency string           `json:"currency"`
	Found    bool             `json:"found"`
}

const (
	qAcceptedJobs = "maintenance.acceptedJobs"
	qRateAt       = "maintenance.rateAt"
)

func (v maintenanceView) AcceptedJobs(
	ctx context.Context,
	c *ops.Call,
	from, to time.Time,
) ([]maintenance.AcceptedJob, error) {
	out, err := ops.Delegate(ctx, c, qAcceptedJobs, acceptedIn{from, to}, v.acceptedJobs)

	return out, apperr.Wrap(err, "delegate maintenance.acceptedJobs")
}

func (v maintenanceView) RateAt(
	ctx context.Context,
	c *ops.Call,
	contractor uuid.UUID,
	at time.Time,
) (map[string]int64, string, bool, error) {
	r, err := ops.Delegate(ctx, c, qRateAt, rateIn{contractor, at}, v.rateAt)

	return r.Lines, r.Currency, r.Found, apperr.Wrap(err, "delegate maintenance.rateAt")
}

// AddJobNote is a write into maintenance: billing publishes JobNoteRequested and maintenance's consumer adds the note
// and its note.added event (IR193).
func (maintenanceView) AddJobNote(
	ctx context.Context,
	call *ops.Call,
	job uuid.UUID,
	message string,
) error {
	var tenant uuid.UUID

	err := call.Tx.QueryRow(ctx, `SELECT current_setting('app.tenant_id')::uuid`).
		Scan(&tenant)
	if err != nil {
		return apperr.Wrap(err, "select current_setting")
	}

	return apperr.Wrap(events.Publish(
		ctx,
		call.Tx,
		tenant,
		"job",
		job,
		events.JobNoteRequested,
		events.JobNote{
			JobID:        job,
			AuthorUserID: call.Principal.UserID,
			Message:      message,
			At:           call.Now,
		},
	), "events.Publish")
}

func (v maintenanceView) acceptedJobs(
	ctx context.Context,
	c *ops.Call,
	in *acceptedIn,
) ([]maintenance.AcceptedJob, error) {
	out, err := v.src.AcceptedJobs(ctx, c, in.From, in.To)

	return out, apperr.Wrap(err, "maintenance.PayoutSource.AcceptedJobs")
}

func (v maintenanceView) rateAt(ctx context.Context, c *ops.Call, in *rateIn) (rateOut, error) {
	lines, currency, found, err := v.src.RateAt(ctx, c, in.ContractorOrgID, in.At)

	return rateOut{lines, currency, found}, apperr.Wrap(err, "maintenance.PayoutSource.RateAt")
}

// registerCrossDomain binds the owner-side handlers of the adapters above.
func registerCrossDomain(
	reg *ops.Registry,
	equipment equipmentView,
	maintenanceReads maintenanceView,
) {
	equipmentDomain := ops.DomainEquipment
	ops.RegisterQuery(reg, equipmentDomain, qUnitState, equipment.unitState)
	ops.RegisterQuery(reg, equipmentDomain, qUnitInstall, equipment.unitInstall)
	ops.RegisterQuery(reg, equipmentDomain, qInstallSite, equipment.installSite)
	ops.RegisterQuery(reg, equipmentDomain, qUnitsOfProperty, equipment.unitsOfProperty)
	ops.RegisterQuery(reg, equipmentDomain, qOrgOfCustomer, equipment.orgOfCustomer)
	ops.RegisterQuery(reg, equipmentDomain, qUnitsOfOrg, equipment.unitsOfOrg)
	ops.RegisterQuery(reg, equipmentDomain, qUnitService, equipment.unitService)
	ops.RegisterQuery(reg, equipmentDomain, qCustomerProfiles, equipment.customerProfiles)
	ops.RegisterQuery(reg, equipmentDomain, qSiteAddress, equipment.siteAddress)
	ops.RegisterQuery(reg, equipmentDomain, qSiteLocation, equipment.siteLocation)
	ops.RegisterQuery(reg, equipmentDomain, qWarrantyEnd, equipment.warrantyEnd)
	ops.RegisterQuery(reg, equipmentDomain, qBriefUnits, equipment.briefUnits)
	ops.RegisterQuery(reg, equipmentDomain, qCustomerOfOrg, equipment.customerOfOrg)
	ops.RegisterQuery(reg, equipmentDomain, qCustomerState, equipment.customerState)
	ops.RegisterQuery(reg, equipmentDomain, qRestrictionTarget, equipment.restrictionTarget)
	ops.RegisterQuery(reg, equipmentDomain, qUnitObservation, equipment.observation)
	ops.RegisterQuery(reg, equipmentDomain, qUnitSeverities, equipment.unitSeverities)
	ops.RegisterQuery(reg, equipmentDomain, qRunHours, equipment.runHours)
	ops.RegisterQuery(reg, equipmentDomain, qBoundDevice, equipment.boundDevice)
	ops.RegisterQuery(reg, equipmentDomain, qOperationBusy, equipment.operationBusy)
	ops.RegisterQuery(reg, ops.DomainMaintenance, qAcceptedJobs, maintenanceReads.acceptedJobs)
	ops.RegisterQuery(reg, ops.DomainMaintenance, qRateAt, maintenanceReads.rateAt)
}
