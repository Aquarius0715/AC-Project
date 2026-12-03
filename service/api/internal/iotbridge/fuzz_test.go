package iotbridge_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/pradita/ac-project/service/api/internal/devicesim"
	"github.com/pradita/ac-project/service/api/internal/iotbridge"
)

// FuzzLiveMessage: whatever a live node sends, on any of its topics, the bridge converts it or refuses it (IR964), and
// what it makes of it can go to the API.
func FuzzLiveMessage(f *testing.F) {
	for _, seed := range []string{
		`{"temp":24.5,"humidity":60,"voltage":230,"power":812,"pm25":0,"timestamp":"2026-10-13T09:00:00+07:00"}`,
		`{"power":"on","mode":"cool","fan":"high","temp":24}`,
		`{"online":true,"fw":"0.4"}`,
		`{"id":"6a1b5e0e-2f4a-4c51-9d0e-1c2b3a4d5e6f","ok":true}`,
		`{"temp":1e308,"timestamp":"0000-01-01T00:00:00Z"}`,
		`null`, `[]`, ``,
	} {
		f.Add([]byte(seed))
	}

	node := iotbridge.NodeDevice{
		Node: "node_1", DeviceID: uuid.New(), UnitID: uuid.New(), Control: true, Sensors: nil,
	}
	for metric := range iotbridge.NodeFields() {
		node.Sensors = append(
			node.Sensors,
			iotbridge.NodeSensor{ID: uuid.New(), Metric: metric, Unit: "x"},
		)
	}

	f.Fuzz(func(t *testing.T, payload []byte) {
		live, err := iotbridge.LiveTriggers(node, payload, receivedAt())
		if err == nil {
			sendable(t, live...)
		}

		state, err := iotbridge.LiveStateTrigger(node, payload, receivedAt())
		if err == nil {
			sendable(t, state)
		}

		result, ok, err := iotbridge.LiveResultTrigger(node.DeviceID, payload, receivedAt())
		if err == nil && ok {
			sendable(t, result)
		}

		at, ok := iotbridge.LiveReplayedAt(payload, receivedAt(), time.Hour)
		if ok {
			replayed, err := iotbridge.LiveReplayTriggers(node, payload, at, receivedAt())
			if err == nil {
				sendable(t, replayed...)
			}
		}

		_, _ = iotbridge.ParseLiveStatus(payload)
	})
}

// FuzzBatch: the same for the telemetry and the acknowledgements of a simulated module.
func FuzzBatch(f *testing.F) {
	for _, message := range []any{
		batch("device-online-rto", 1, 2),
		map[string]any{"commandId": uuid.NewString(), "result": "applied"},
	} {
		body, err := json.Marshal(message)
		if err != nil {
			f.Fatal(err)
		}

		f.Add(body)
	}

	resolver := iotbridge.NewResolver(iotbridge.Links())

	f.Fuzz(func(t *testing.T, payload []byte) {
		var readings devicesim.Batch
		if json.Unmarshal(payload, &readings) == nil {
			triggers, _ := resolver.Triggers(
				iotbridge.ToScenario(readings, receivedAt(), time.Hour, time.Minute),
				receivedAt(),
			)
			sendable(t, triggers...)
		}

		var ack devicesim.Ack
		if json.Unmarshal(payload, &ack) == nil {
			trigger, ok, err := iotbridge.CommandTrigger(ack, receivedAt())
			if err == nil && ok {
				sendable(t, trigger)
			}
		}
	})
}

func sendable(t *testing.T, triggers ...iotbridge.Trigger) {
	t.Helper()

	for _, trigger := range triggers {
		_, err := json.Marshal(trigger)
		if err != nil {
			t.Errorf("%+v: %v", trigger, err)
		}
	}
}
