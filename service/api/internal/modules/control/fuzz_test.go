package control_test

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/pradita/ac-project/service/api/internal/modules/control"
)

// FuzzParseAction: an action that is taken is the same action after it was stored as JSON and read again (IR964).
func FuzzParseAction(f *testing.F) {
	for _, seed := range []string{
		`{"kind":"set_power","power":true}`,
		`{"kind":"set_temperature","celsius":24.5}`,
		`{"kind":"set_mode","mode":"cool"}`,
		`{"kind":"set_fan","fanLevel":"high"}`,
		`{"kind":"ventilate","level":"low"}`,
		`{"kind":"set_temperature","celsius":1e308}`,
		`null`, ``,
	} {
		f.Add([]byte(seed))
	}

	f.Fuzz(func(t *testing.T, raw []byte) {
		action, ok := control.ParseAction(raw)
		if !ok {
			return
		}

		stored, err := json.Marshal(action)
		if err != nil {
			t.Fatal(err)
		}

		again, ok := control.ParseAction(stored)
		if !ok || !reflect.DeepEqual(again, action) {
			t.Errorf("%s was read again as %+v", stored, again)
		}
	})
}
