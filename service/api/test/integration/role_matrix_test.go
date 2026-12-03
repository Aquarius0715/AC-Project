package integration_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/ops"
	"github.com/pradita/ac-project/service/api/internal/platform/authz"
)

// TestRoleMatrix calls every operation as every kind of caller its authorization gives nothing (IR958): nobody signed
// in is UNAUTHENTICATED, and a signed-in caller without the role or the permission is FORBIDDEN, whatever the input.
// The input holds the route's path parameters alone, so the permission is what refuses a call that would fail on its
// input too. The HQ actors hold different permissions: one of them has restriction.override alone.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestRoleMatrix(t *testing.T) {
	srv := server(t)
	callers := map[string]*actor{
		"nobody": nil, roleClient: customerB(), roleContractor: contrB(), roleTechnician: techB(),
		"HQ operator": hq(), "HQ restrictions": restrMgr(), "HQ override only": overrider(),
	}
	principals := map[string]*authz.Principal{}

	for name, caller := range callers {
		if caller != nil {
			principals[name] = principalOf(t, caller)
		}
	}

	refused := 0

	for _, spec := range ops.Catalog {
		expr, err := authz.Parse(spec.Authorization)
		if err != nil {
			t.Fatal(err)
		}

		for name, caller := range callers {
			if len(expr.Candidates(principals[name])) > 0 {
				continue
			}

			want := http.StatusForbidden
			if caller == nil {
				want = http.StatusUnauthorized
			}

			refused++

			if code, res := post(srv, caller, spec.Name, pathInput(t, spec)); code != want {
				t.Errorf("%s as %s: %d %v, want %d", spec.Name, name, code, res["messageKey"], want)
			}
		}
	}

	if refused < len(ops.Catalog) {
		t.Errorf("only %d refused calls for %d operations", refused, len(ops.Catalog))
	}
}

// pathInput is the operation's input with its first route's path parameters and nothing else.
func pathInput(t *testing.T, spec ops.Spec) string {
	t.Helper()

	input := map[string]any{}

	for _, param := range ops.PathParams(spec.Routes[0].Path) {
		parts := strings.Split(param, ".")
		object := input

		for _, part := range parts[:len(parts)-1] {
			next, ok := object[part].(map[string]any)
			if !ok {
				next = map[string]any{}
				object[part] = next
			}

			object = next
		}

		object[parts[len(parts)-1]] = uuid.NewString()
	}

	if f := spec.Routes[0].FixedField; f != "" {
		input[f] = spec.Routes[0].FixedValue
	}

	body, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}

	return string(body)
}

// principalOf is the role and the permissions the fixture gives the caller.
func principalOf(t *testing.T, caller *actor) *authz.Principal {
	t.Helper()

	for _, seeded := range seedFixture(t).Actors {
		if seeded.MembershipID != caller.membership {
			continue
		}

		permissions := map[string]bool{}
		for _, permission := range seeded.Permissions {
			permissions[permission] = true
		}

		return &authz.Principal{Role: seeded.Role, Permissions: permissions, ClientRole: ""}
	}

	t.Fatalf("no actor %s in the fixture", caller.membership)

	return nil
}

// allowedCaller is a caller whose role and permissions the operation takes, HQ first: one a test of the input rules
// calls it as, since the permission is checked before the input (IR958).
func allowedCaller(t *testing.T, spec ops.Spec) *actor {
	t.Helper()

	expr, err := authz.Parse(spec.Authorization)
	if err != nil {
		t.Fatal(err)
	}

	for _, caller := range []*actor{hq(), restrMgr(), customerA(), contrA(), techA()} {
		if len(expr.Candidates(principalOf(t, caller))) > 0 {
			return caller
		}
	}

	t.Fatalf("%s: no actor of the fixture may call it", spec.Name)

	return nil
}
