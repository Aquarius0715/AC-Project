package integration_test

import (
	"maps"
	"net/http"
	"strconv"
	"testing"

	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/seed"
)

const (
	opCreateRequest = "installationRequests.create"
	fieldUnitIDsJS  = "unitIds"
	originClientJS  = "client_request"
	installedJSON   = "installed"
)

// unitsRequest is an installationRequests.create body that names existing aircons: space "" leaves the space out,
// model "" the model, and quantity < 0 takes the number of units.
func unitsRequest(
	prop, space string,
	units []string,
	quantity int,
	model string,
	withIoT bool,
) string {
	if quantity < 0 {
		quantity = len(units)
	}

	body := `{"propertyId":"` + prop + `","quantity":` + strconv.Itoa(quantity) + `,"withIot":` +
		strconv.FormatBool(
			withIoT,
		) + `,"unitIds":` + idList(units) + `,"preferredSlots":` + threeSlots()
	if space != "" {
		body += `,"spaceId":"` + space + `"`
	}

	if model != "" {
		body += `,"modelId":"` + model + `"`
	}

	return body + "}"
}

// asStrs reads a JSON array of strings.
func asStrs(t *testing.T, v any) []string {
	t.Helper()

	list := asArr(t, v)
	out := make([]string, 0, len(list))

	for _, item := range list {
		out = append(out, asStr(t, item))
	}

	return out
}

// TestInstallationRequestUnits (DEC-113, IR931): an owner asks for an IoT device on its installed aircons; HQ makes an
// installation job on each named unit, which stays installed, and a named unit is not removed or named twice.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestInstallationRequestUnits(t *testing.T) {
	srv := server(t)
	org, seedProp, model := installBase(t)
	built := addStructure(t, srv, model)

	code, res := write(
		srv,
		customerA(),
		opAddUnit,
		`{"propertyId":"`+built.property+`","spaceId":"`+built.room+
			`","displayName":"Desk AC","modelId":"`+model+`"}`,
		0,
	)
	desk, _ := added(t, "add a second unit", code, res)

	code, res = write(
		srv,
		customerA(),
		opAddUnit,
		`{"propertyId":"`+built.property+`","spaceId":"`+built.floor+
			`","displayName":"Hall AC","modelId":"`+model+`"}`,
		0,
	)
	hall, _ := added(t, "add a unit on the floor", code, res)

	planned := plannedUnit(t, srv, org, built.property, model)
	create := func(body string) (int, map[string]any) { return write(srv, customerA(), opCreateRequest, body, 0) }
	pair := []string{built.unit, desk}

	// the shape: the count is the quantity, no model, an IoT device, distinct IDs
	code, res = create(unitsRequest(built.property, "", pair, 3, "", true))
	refusal(t, "a quantity other than the count", code, res, "quantity="+apperr.KeyCount)

	code, res = create(unitsRequest(built.property, "", pair, -1, model, true))
	refusal(t, "a model with the units", code, res, "modelId="+apperr.KeyNotAllowed)

	code, res = create(unitsRequest(built.property, "", pair, -1, "", false))
	refusal(t, "units without an IoT device", code, res, "withIot="+apperr.KeyInvalid)

	code, res = create(unitsRequest(built.property, "", []string{desk, desk}, -1, "", true))
	refusal(t, "a unit twice", code, res, fieldUnitIDsJS+"="+apperr.KeyInvalid)

	// the units: installed and active ones of the property, in the space when one is given
	for name, units := range map[string][]string{
		"another property's unit": {seed.ID("unit-non-rto").String()},
		"a planned unit":          {planned},
	} {
		code, res = create(unitsRequest(built.property, "", units, -1, "", true))
		refusal(t, name, code, res, fieldUnitIDsJS+"="+apperr.KeyInvalid)
	}

	code, res = create(unitsRequest(built.property, built.room, []string{hall}, -1, "", true))
	refusal(t, "a unit outside the space", code, res, fieldUnitIDsJS+"="+apperr.KeyInvalid)

	if code, _ = write(
		srv,
		customerB(),
		opCreateRequest,
		unitsRequest(built.property, "", pair, -1, "", true),
		0,
	); code != http.StatusNotFound {
		t.Errorf("another customer naming the units: %d", code)
	}

	code, res = create(unitsRequest(built.property, built.room, pair, -1, "", true))
	if code != http.StatusOK || data(res)["quantity"] != float64(2) || data(res)["modelId"] != nil {
		t.Fatalf("request an IoT device for two aircons: %d %v", code, res)
	}

	request := asStr(t, data(res)["id"])
	if row := requestRow(t, srv, customerA(), request); row == nil ||
		idList(asStrs(t, row[fieldUnitIDsJS])) != idList(pair) {
		t.Errorf("the request lists its units: %v", row)
	}

	// a named unit is in no other submitted request and is not removed
	code, res = create(unitsRequest(built.property, "", []string{desk, hall}, -1, "", true))
	conflictKey(t, "a unit named twice", code, res, "error.unitRequested")

	code, res = write(srv, customerA(), opRemove, removeBody(kindUnitJS, built.unit), built.unitVer)
	conflictKey(t, "remove a named unit", code, res, keyRequested)

	link := func(unit string, extra map[string]string) (int, map[string]any) {
		fields := map[string]string{
			fieldType:      installationType,
			fieldRequestID: `"` + request + `"`,
		}
		maps.Copy(fields, extra)

		return write(srv, hq(), "jobs.create", jobBody(unit, fields), 0)
	}

	// HQ makes an installation job on each named unit only, one per unit, and the unit stays installed
	code, res = link(hall, nil)
	refusal(
		t,
		"a job on a unit the request does not name",
		code,
		res,
		fieldType+"="+apperr.KeyInvalidState,
	)

	code, res = link(built.unit, map[string]string{fieldRequestID: ""})
	refusal(t, "an installation job on an installed unit without the request", code, res,
		fieldType+"="+apperr.KeyInvalidState)

	code, res = link(built.unit, nil)
	if code != http.StatusOK || data(res)["origin"] != originClientJS {
		t.Fatalf("the job on the first unit: %d %v", code, res)
	}

	if code, _ = link(built.unit, nil); code != http.StatusConflict {
		t.Errorf("a second job on the same unit: %d", code)
	}

	if code, res = link(desk, nil); code != http.StatusOK {
		t.Fatalf("the job on the second unit: %d %v", code, res)
	}

	row := requestRow(t, srv, customerA(), request)
	if row == nil || row["status"] != stateApproved || len(asStrs(t, row["jobIds"])) != 2 {
		t.Errorf("the request after its jobs: %v", row)
	}

	if state := installState(t, built.unit); state != installedJSON {
		t.Errorf("the named unit's state: %s", state)
	}

	// an empty unitIds is a request for new aircons, as before
	code, res = create(unitsRequest(seedProp, "", nil, 1, "", true))
	if code != http.StatusOK {
		t.Errorf("a request for new units still goes: %d %v", code, res)
	}
}
