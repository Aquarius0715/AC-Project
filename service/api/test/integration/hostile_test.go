package integration_test

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"os"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/pradita/ac-project/service/api/internal/ops"
)

// TestHostileInputs sends every operation inputs generated from its own input type, as every caller who may call it
// (IR959): mostly plausible values, so a call gets past the first rules, mixed with the ones that break a service — a NUL
// character, text past every limit, numbers and dates at the end of their range, null in a list, another record's ID.
// Whatever the input, the answer is a result or a refusal, never a failure of the service (5xx).
//
// The calls change the database, so the test needs one of its own: it runs only with AC_HOSTILE_ROUNDS, the inputs per
// operation and caller (make test-hostile). AC_HOSTILE_SEED repeats a run; a failure prints the operation and its input.
//
//nolint:paralleltest // the integration tests share one server and the seeded test database
func TestHostileInputs(t *testing.T) {
	rounds, err := strconv.Atoi(os.Getenv("AC_HOSTILE_ROUNDS"))
	if err != nil || rounds < 1 {
		t.Skip("changes the database: needs AC_HOSTILE_ROUNDS and a database of its own")
	}

	seedNumber, err := strconv.ParseUint(os.Getenv("AC_HOSTILE_SEED"), 10, 64)
	if err != nil {
		seedNumber = uint64(time.Now().UnixNano())
	}

	t.Logf("AC_HOSTILE_SEED=%d", seedNumber)

	srv := server(t)
	inputs := newHostile(t, seedNumber)
	callers := []*actor{hq(), restrMgr(), customerA(), contrA(), techA()}
	answers := map[int]int{}
	failures := map[string]int{}

	for _, operation := range srv.Registry.Operations() {
		name := operation.Spec.Name
		if strings.HasPrefix(name, "demo.") || strings.HasPrefix(name, "demoSession.") {
			continue // the demo panel: resets the data and signs its own users out
		}

		for _, caller := range callers {
			if len(operation.Expr.Candidates(principalOf(t, caller))) == 0 {
				continue
			}

			for range rounds {
				body := inputs.body(t, operation)

				code, res := write(srv, caller, name, body, inputs.random.IntN(4))
				answers[code]++

				if code < 500 {
					continue
				}

				failures[name]++
				if failures[name] <= 2 {
					t.Errorf("%s as %s: %d %v\n%s", name, caller.membership, code, res["code"], clip(body))
				}
			}
		}
	}

	t.Logf("answers by status: %v", answers)

	if answers[200] == 0 {
		t.Error("no generated input was accepted: the generator reaches no handler")
	}
}

func clip(s string) string {
	if len(s) > 600 {
		return s[:600] + "…"
	}

	return s
}

// hostile generates the inputs of operations from their Go types.
type hostile struct {
	random *rand.Rand
	ids    map[string][]string // the IDs of every table, by the table's name in lower case without "s"
	words  map[string][]string // the literals a contract field takes, by the field's name
}

var contractLiterals = regexp.MustCompile(`(\w+)\??:((?:'[^']+'\|?)+)`)

func newHostile(t *testing.T, seedNumber uint64) *hostile {
	t.Helper()

	//nolint:gosec // G404: test inputs, repeatable from their seed
	h := &hostile{random: rand.New(rand.NewPCG(seedNumber, 1)), ids: map[string][]string{}, words: map[string][]string{}}

	contracts, err := os.ReadFile("../../../../docs/02-design/service-contracts.ts")
	if err != nil {
		t.Fatal(err)
	}

	for _, m := range contractLiterals.FindAllStringSubmatch(string(contracts), -1) {
		for word := range strings.SplitSeq(strings.ReplaceAll(m[2], "'", ""), "|") {
			if word != "" {
				h.words[m[1]] = append(h.words[m[1]], word)
			}
		}
	}

	conn, err := pgx.Connect(t.Context(), testDB("postgres"))
	if err != nil {
		t.Fatal(err)
	}

	defer func() { _ = conn.Close(context.WithoutCancel(t.Context())) }()

	rows, err := conn.Query(t.Context(), `SELECT table_schema || '.' || table_name, table_name FROM information_schema.columns
		WHERE column_name = 'id' AND data_type = 'uuid' AND table_schema NOT IN ('pg_catalog', 'information_schema')`)
	if err != nil {
		t.Fatal(err)
	}

	tables, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct{ Qualified, Name string }])
	if err != nil {
		t.Fatal(err)
	}

	for _, table := range tables {
		found, err := conn.Query(t.Context(), "SELECT id::text FROM "+table.Qualified+" LIMIT 12")
		if err != nil {
			t.Fatal(err)
		}

		ids, err := pgx.CollectRows(found, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}

		h.ids[kindOf(table.Name)] = append(h.ids[kindOf(table.Name)], ids...)
	}

	return h
}

// kindOf is what a table, an ID field or an operation's resource is about: units, unitId and unitIds are "unit".
func kindOf(name string) string {
	name = strings.ToLower(strings.ReplaceAll(name, "_", ""))
	name = strings.TrimSuffix(strings.TrimSuffix(name, "ids"), "id")

	return strings.TrimSuffix(name, "s")
}

func (h *hostile) body(t *testing.T, operation *ops.Operation) string {
	t.Helper()

	resource, _, _ := strings.Cut(operation.Spec.Name, ".")

	body, err := json.Marshal(h.value(reflect.TypeOf(operation.NewInput()), resource, 0))
	if err != nil {
		t.Fatal(err)
	}

	return string(body)
}

func (h *hostile) chance(percent int) bool { return h.random.IntN(100) < percent }

func oneOf[T any](h *hostile, values ...T) T { return values[h.random.IntN(len(values))] }

// value is a JSON value for a field of the type; name is the field's.
func (h *hostile) value(typ reflect.Type, name string, depth int) any {
	if h.chance(1) {
		return oneOf[any](h, nil, "", -1, []any{nil}, map[string]any{}, true) // any kind of value at all
	}

	switch typ {
	case reflect.TypeFor[uuid.UUID]():
		return h.id(name)
	case reflect.TypeFor[time.Time]():
		return h.instant()
	case reflect.TypeFor[json.RawMessage]():
		return h.raw(name, depth)
	}

	switch typ.Kind() {
	case reflect.Pointer:
		if depth > 0 && h.chance(35) {
			return nil
		}

		return h.value(typ.Elem(), name, depth)
	case reflect.Struct:
		return h.object(typ, name, depth)
	case reflect.Slice, reflect.Array:
		if typ.Elem().Kind() == reflect.Uint8 {
			return oneOf(h, "", "AAAA", "iVBORw0KGgo=", "/9j/4AAQ", "JVBERi0xLjQ=", "!")
		}

		list := make([]any, oneOf(h, 0, 1, 1, 1, 2, 3))
		for i := range list {
			list[i] = h.value(typ.Elem(), name, depth+1)
		}

		return list
	case reflect.Map:
		return map[string]any{h.text(name): h.value(typ.Elem(), name, depth+1)}
	case reflect.Bool:
		return h.chance(50)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8,
		reflect.Uint16, reflect.Uint32, reflect.Uint64:
		if h.chance(85) {
			return h.random.IntN(40)
		}

		return oneOf[any](h, -1, math.MaxInt32, math.MaxInt32+1, int64(math.MaxInt64), int64(math.MinInt64))
	case reflect.Float32, reflect.Float64:
		if h.chance(85) {
			return float64(h.random.IntN(400)) / 10
		}

		return oneOf(h, -1, 1e15, 1e300, -1e300, 1e-300)
	case reflect.String:
		return h.text(name)
	default:
		return nil
	}
}

func (h *hostile) object(typ reflect.Type, name string, depth int) map[string]any {
	object := map[string]any{}

	for field := range typ.Fields() {
		tag, options, _ := strings.Cut(field.Tag.Get("json"), ",")

		if field.Anonymous && tag == "" {
			embedded := field.Type
			if embedded.Kind() == reflect.Pointer {
				embedded = embedded.Elem()
			}

			for key, value := range h.object(embedded, name, depth) {
				object[key] = value
			}

			continue
		}

		if tag == "" || tag == "-" || !field.IsExported() || strings.Contains(options, "omitempty") && h.chance(40) {
			continue
		}

		about := tag
		if tag == "id" {
			about = name
		}

		object[tag] = h.value(field.Type, about, depth+1)
	}

	return object
}

func (h *hostile) id(name string) string {
	if known := h.ids[kindOf(name)]; len(known) > 0 && h.chance(80) {
		return oneOf(h, known...)
	}

	if h.chance(50) {
		for _, known := range h.ids { // another kind of record
			if len(known) > 0 {
				return oneOf(h, known...)
			}
		}
	}

	return oneOf(h, uuid.NewString(), uuid.Nil.String(), uuid.Max.String())
}

func (h *hostile) instant() string {
	if h.chance(85) {
		return clock().Add(time.Duration(h.random.IntN(2000)-600) * time.Hour).Format(time.RFC3339)
	}

	return oneOf(h, "0001-01-01T00:00:00Z", "9999-12-31T23:59:59Z", "0000-01-01T00:00:00Z", "1970-01-01T00:00:00+14:00",
		"2026-02-29T00:00:00Z", "294277-01-01T00:00:00Z", "")
}

func (h *hostile) text(name string) string {
	lower := strings.ToLower(name)

	switch {
	case len(h.words[name]) > 0 && h.chance(85):
		return oneOf(h, h.words[name]...)
	case strings.HasSuffix(lower, "id") && h.chance(80):
		return h.id(name)
	case strings.Contains(lower, "email") && h.chance(70):
		return fmt.Sprintf("hostile-%d@example.com", h.random.IntN(1e9))
	case (strings.Contains(lower, "date") || strings.HasSuffix(lower, "day") || lower == "from" || lower == "to") && h.chance(70):
		return oneOf(h, "2026-09-20", "2026-10-01", "0000-00-00", "9999-12-31", "5874898-01-01")
	case strings.Contains(lower, "time") && h.chance(60):
		return oneOf(h, "09:00", "24:00", "25:61", "Asia/Kuala_Lumpur", "Local", "../../etc/passwd")
	case h.chance(55):
		return fmt.Sprintf("Plain text number %d", h.random.IntN(1000))
	}

	return oneOf(h, "", " ", "\x00", "before\x00after", "‮gpj.exe", "' OR 1=1 --", "%_%", `\`, "<script>alert(1)</script>",
		"{}", "[", "NaN", "Infinity", "-0", "1e999", "İı \U0001F9CA", "￿", strings.Repeat("長", 5000),
		strings.Repeat("a", 70_000), "\r\nBcc: x@example.com", "{{7*7}}", "${jndi:ldap://x}")
}

// raw is a value for a field the operation reads as JSON of its own: an object with a kind, or anything.
func (h *hostile) raw(name string, depth int) any {
	if depth > 4 || h.chance(15) {
		return oneOf[any](h, nil, 0, "", "\x00", []any{}, []any{nil}, map[string]any{}, 1e308, false)
	}

	object := map[string]any{}
	keys := []string{"kind", "type", "value", "unitId", "from", "to", "status", "metric", "operator", "power", "celsius", "\x00"}

	for range h.random.IntN(5) {
		key := oneOf(h, keys...)
		object[key] = oneOf[any](h, h.text(key), h.random.IntN(50), h.chance(50), h.raw(name, depth+1), nil)
	}

	return object
}

