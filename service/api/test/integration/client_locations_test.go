package integration_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/platform/apperr"
	"github.com/pradita/ac-project/service/api/internal/seed"
	apiserver "github.com/pradita/ac-project/service/api/internal/server"
)

const (
	opAddProperty  = "locations.addProperty"
	opAddSpace     = "locations.addSpace"
	opAddUnit      = "locations.addUnit"
	opRemove       = "locations.remove"
	keyNotEmpty    = "error.notEmpty"
	keyUnitInUse   = "error.unitInUse"
	keyRequested   = "error.locationRequested"
	kindPropertyJS = "property"
	kindSpaceJS    = "space"
	kindUnitJS     = "unit"
)

// added is the ID and version of a location the call created; the test fails on any other answer.
func added(t *testing.T, name string, code int, res map[string]any) (string, int) {
	t.Helper()

	if code != http.StatusOK {
		t.Fatalf("%s: %d %v", name, code, res)
	}

	version, _ := data(res)["version"].(float64)

	return asStr(t, data(res)["id"]), int(version)
}

// removeBody is a locations.remove body.
func removeBody(kind, id string) string {
	return `{"target":{"kind":"` + kind + `","id":"` + id + `"}}`
}

// conflictKey checks a CONFLICT with the message key.
func conflictKey(t *testing.T, name string, code int, res map[string]any, key string) {
	t.Helper()

	if code != http.StatusConflict || res["messageKey"] != key {
		t.Errorf("%s: %d %v, want CONFLICT %s", name, code, res, key)
	}
}

// clientStructure adds a property with a floor, a room in it and an aircon in the room for customer A's owner.
type clientStructure struct {
	property, floor, room, unit             string
	propertyVer, floorVer, roomVer, unitVer int
}

func addStructure(t *testing.T, srv *apiserver.Server, model string) clientStructure {
	t.Helper()

	var built clientStructure

	name := "Villa " + uuid.NewString()[:8]
	code, res := write(
		srv,
		customerA(),
		opAddProperty,
		`{"kind":"home","name":" `+name+` ","address":"Jl. Melati 3"}`,
		0,
	)
	built.property, built.propertyVer = added(t, "add a property", code, res)

	if data(res)["name"] != name || data(res)["accessInstructions"] != nil ||
		data(res)["location"] != nil {
		t.Errorf("the property as added: %v", data(res))
	}

	code, res = write(srv, customerA(), opAddSpace,
		`{"propertyId":"`+built.property+`","parentSpaceId":null,"kind":"floor","name":"1F"}`, 0)
	built.floor, built.floorVer = added(t, "add a floor", code, res)

	code, res = write(
		srv,
		customerA(),
		opAddSpace,
		`{"propertyId":"`+built.property+`","parentSpaceId":"`+built.floor+`","kind":"room","name":"Study"}`,
		0,
	)
	built.room, built.roomVer = added(t, "add a room", code, res)

	code, res = write(
		srv,
		customerA(),
		opAddUnit,
		`{"propertyId":"`+built.property+`","spaceId":"`+built.room+`","displayName":"Study AC","modelId":"`+model+`"}`,
		0,
	)
	built.unit, built.unitVer = added(t, "add a unit", code, res)

	unit := data(res)
	if unit["installState"] != installedJSON || unit["iotModelId"] != nil ||
		unit["installedAt"] != nil ||
		unit["spaceId"] != built.room {
		t.Errorf("the unit as added: %v", unit)
	}

	return built
}

// TestClientLocations (DEC-113, IR929): a customer owner adds its properties, floors, rooms and aircons, and removes
// what holds nothing and has no history; a member, HQ and another customer cannot.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestClientLocations(t *testing.T) {
	srv := server(t)
	org, _, model := installBase(t)
	built := addStructure(t, srv, model)

	code, res := write(
		srv,
		customerA(),
		opAddProperty,
		`{"kind":"home","name":"   ","address":null}`,
		0,
	)
	refusal(t, "a blank name", code, res, "name="+apperr.KeyLength)

	code, res = write(
		srv,
		customerA(),
		opAddProperty,
		`{"kind":"shop","name":"Shop","address":null}`,
		0,
	)
	refusal(t, "an unknown kind", code, res, "kind="+apperr.KeyInvalid)

	code, res = write(srv, customerA(), opAddSpace,
		`{"propertyId":"`+built.property+`","parentSpaceId":null,"kind":"floor","name":"1f"}`, 0)
	conflictKey(t, "a sibling with the name", code, res, apperr.KeyDuplicateSiblingName)

	code, res = write(
		srv,
		customerA(),
		opAddUnit,
		`{"propertyId":"`+built.property+`","spaceId":null,"displayName":"Hall AC","modelId":"`+uuid.NewString()+`"}`,
		0,
	)
	refusal(t, "an unknown model", code, res, "modelId=error.unknownModel")

	// another customer's property is not found; HQ adds through its own register, not here
	if code, _ = write(
		srv,
		customerB(),
		opAddSpace,
		`{"propertyId":"`+built.property+`","parentSpaceId":null,"kind":"floor","name":"2F"}`,
		0,
	); code != http.StatusNotFound {
		t.Errorf("customer B adding to customer A's property: %d", code)
	}

	if code, _ = write(
		srv,
		customerB(),
		opAddUnit,
		`{"propertyId":"`+built.property+`","spaceId":null,"displayName":"B AC","modelId":"`+model+`"}`,
		0,
	); code != http.StatusNotFound {
		t.Errorf("customer B adding a unit to customer A's property: %d", code)
	}

	if code, _ = write(
		srv,
		hq(),
		opAddProperty,
		`{"kind":"home","name":"HQ","address":null}`,
		0,
	); code != http.StatusForbidden {
		t.Errorf("HQ: %d", code)
	}

	if code, _ = write(
		srv,
		customerB(),
		opRemove,
		removeBody(kindUnitJS, built.unit),
		built.unitVer,
	); code != http.StatusNotFound {
		t.Errorf("customer B removing customer A's unit: %d", code)
	}

	// what holds a unit or a child space stays
	code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindSpaceJS, built.floor),
		built.floorVer,
	)
	conflictKey(t, "a floor with a room", code, res, keyNotEmpty)

	code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindSpaceJS, built.room),
		built.roomVer,
	)
	conflictKey(t, "a room with an aircon", code, res, keyNotEmpty)

	code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindPropertyJS, built.property),
		built.propertyVer,
	)
	conflictKey(t, "a property with floors", code, res, keyNotEmpty)

	// a unit under contract is never the client's to remove
	var contracted string

	ownerScan(
		t,
		`SELECT cu.unit_id::text FROM billing.contract_units cu JOIN assets.units u ON u.id = cu.unit_id
		WHERE u.customer_org_id = $1 AND NOT u.archived LIMIT 1`,
		[]any{org},
		&contracted,
	)

	var contractedVer int

	ownerScan(
		t,
		`SELECT version FROM assets.units WHERE id = $1`,
		[]any{contracted},
		&contractedVer,
	)

	code, res = write(srv, customerA(), opRemove, removeBody(kindUnitJS, contracted), contractedVer)
	conflictKey(t, "a unit under contract", code, res, keyUnitInUse)

	code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindUnitJS, built.unit),
		built.unitVer+1,
	)
	conflictKey(t, "an old version", code, res, apperr.KeyVersionConflict)

	code, res = write(srv, customerA(), opRemove, removeBody(kindUnitJS, built.unit), 0)
	refusal(t, "no version", code, res, "expectedVersion="+apperr.KeyRequired)

	// emptied from the inside out, everything goes
	for _, step := range []struct {
		name, kind, id string
		version        int
	}{
		{"the aircon", kindUnitJS, built.unit, built.unitVer},
		{"the room", kindSpaceJS, built.room, built.roomVer},
		{"the floor", kindSpaceJS, built.floor, built.floorVer},
		{"the property", kindPropertyJS, built.property, built.propertyVer},
	} {
		code, res = write(srv, customerA(), opRemove, removeBody(step.kind, step.id), step.version)
		if code != http.StatusOK || data(res)["deleted"] != true || data(res)["id"] != step.id {
			t.Errorf("remove %s: %d %v", step.name, code, res)
		}
	}

	if code, _ = post(
		srv,
		customerA(),
		"units.get",
		`{"id":"`+built.unit+`"}`,
	); code != http.StatusNotFound {
		t.Errorf("the removed unit: %d", code)
	}

	code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindPropertyJS, built.property),
		built.propertyVer+1,
	)
	if code != http.StatusNotFound {
		t.Errorf("an archived property: %d %v", code, res)
	}
}

// TestClientLocationsRequested: nothing named by a submitted installation request is removed until HQ decides or the
// owner cancels it.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestClientLocationsRequested(t *testing.T) {
	srv := server(t)

	code, res := write(srv, customerA(), opAddProperty,
		`{"kind":"office","name":"Annex `+uuid.NewString()[:8]+`","address":null}`, 0)
	property, version := added(t, "add a property", code, res)

	code, res = write(
		srv,
		customerA(),
		"installationRequests.create",
		requestBody(property, 1, threeSlots()),
		0,
	)
	request, requestVer := added(t, "request an installation", code, res)

	code, res = write(srv, customerA(), opRemove, removeBody(kindPropertyJS, property), version)
	conflictKey(t, "a requested property", code, res, keyRequested)

	if code, res = write(
		srv,
		customerA(),
		"installationRequests.cancel",
		`{"id":"`+request+`"}`,
		requestVer,
	); code != http.StatusOK {
		t.Fatalf("cancel the request: %d %v", code, res)
	}

	if code, res = write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindPropertyJS, property),
		version,
	); code != http.StatusOK {
		t.Errorf("remove after the cancel: %d %v", code, res)
	}
}

// TestClientLocationsMember: a member reads and renames but does not change the structure.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestClientLocationsMember(t *testing.T) {
	srv := server(t)
	_, prop, model := installBase(t)

	owner(
		t,
		`UPDATE identity.memberships SET client_role = 'member' WHERE id = $1`,
		seed.ID(membershipCustomerA),
	)
	t.Cleanup(func() {
		owner(
			t,
			`UPDATE identity.memberships SET client_role = 'owner' WHERE id = $1`,
			seed.ID(membershipCustomerA),
		)
	})

	for operation, body := range map[string]string{
		opAddProperty: `{"kind":"home","name":"Member home","address":null}`,
		opAddSpace:    `{"propertyId":"` + prop + `","parentSpaceId":null,"kind":"floor","name":"Member floor"}`,
		opAddUnit:     `{"propertyId":"` + prop + `","spaceId":null,"displayName":"Member AC","modelId":"` + model + `"}`,
	} {
		if code, res := write(srv, customerA(), operation, body, 0); code != http.StatusForbidden {
			t.Errorf("member %s: %d %v", operation, code, res)
		}
	}

	var version int

	ownerScan(t, `SELECT version FROM assets.properties WHERE id = $1`, []any{prop}, &version)

	if code, res := write(
		srv,
		customerA(),
		opRemove,
		removeBody(kindPropertyJS, prop),
		version,
	); code != http.StatusForbidden {
		t.Errorf("member remove: %d %v", code, res)
	}
}
