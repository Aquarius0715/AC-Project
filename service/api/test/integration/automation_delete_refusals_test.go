package integration_test

import (
	"testing"
)

// TestAutomationDeleteNeedsAnID: deleting an automation without an id is refused as VALIDATION on id, before any rule
// of the owner or the scope is checked (control automations.delete; AutomationIDInput.Validate).
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestAutomationDeleteNeedsAnID(t *testing.T) {
	s := server(t)
	code, res := post(
		s,
		customerA(),
		"automations.delete",
		`{"id":"00000000-0000-0000-0000-000000000000"}`,
	)
	refusal(t, "automations.delete nil id", code, res, "id=error.required")
}
