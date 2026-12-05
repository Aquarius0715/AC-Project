import { describe, expect, it } from "vitest";
import { translator } from "@ac/web/lib/i18n";
import {
  actionText, autoDraft, autoErrors, autoInput, conditionText, decisionWord, disabledReasonWord, evaluationInput, evaluationKey, policyGroups, reasonWord,
  type ApiAutoPolicy, type AutoDraft, type FactRow,
} from "@ac/web/lib/automation";

const PEAK_SAVER = "Peak saver";
const MYR_PER_KWH = "MYR_per_kWh";
const TEXT_2026_09_15T01_00_00_000Z = "2026-09-15T01:00:00.000Z";

const policy = (over: Partial<ApiAutoPolicy>): ApiAutoPolicy => {
  return {
    id: "p1", version: 2, kind: "automation", name: PEAK_SAVER, unitIds: ["u1"], ownerMembershipId: "m-hq", timezone: "Asia/Kuala_Lumpur", enabled: true, priority: 60,
    disabledReason: null, condition: { type: "tariff", operator: "gt", value: 0.6, unit: MYR_PER_KWH }, action: { kind: "set_temperature", celsius: 26 }, ...over,
  };
};
const customerOf = new Map([["u1", "Demo Customer A"], ["u2", "Demo Customer B"]]);

describe("HQ automation policies (FR-A11, DD-A11)", () => {
  it("words every condition and action as one sentence", () => {
    expect([
      conditionText({ type: "occupancy", occupied: true }), conditionText({ type: "peak", active: false }), conditionText({ type: "tariff", operator: "gte", value: 0.6, unit: MYR_PER_KWH }),
      conditionText({ type: "solar", operator: "lt", value: 2, unit: "kW" }), conditionText({ type: "battery", operator: "lte", value: 1.5, unit: "kW" }),
    ]).toStrictEqual(["When the room is occupied", "When no peak period is active", "When the electricity tariff is ≥ 0.6 MYR/kWh", "When solar output is < 2 kW", "When battery output is ≤ 1.5 kW"]);
    expect([
      actionText({ kind: "set_power", power: false }), actionText({ kind: "set_temperature", celsius: 26 }), actionText({ kind: "set_mode", mode: "dry" }),
      actionText({ kind: "set_fan", fanLevel: "high" }), actionText({ kind: "ventilate", level: "low" }),
    ]).toStrictEqual(["turn the AC off", "set the temperature to 26 °C", "switch to dry mode", "set the fan to high", "ventilate at low"]);
  });

  it("groups policies by customer, policies across customers first, by priority then ID", () => {
    const groups = policyGroups([
      policy({ id: "p2", priority: 40 }), policy({}), policy({ id: "p3", unitIds: ["u1", "u2"], enabled: false, disabledReason: "consent_revoked" }), policy({ id: "p4", unitIds: ["u9"] }),
    ], customerOf);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toStrictEqual([["Across customers", ["p3"]], ["Demo Customer A", ["p1", "p2"]], ["unknown customer", ["p4"]]]);
    expect(groups[0]?.rows[0]).toMatchObject({ sentence: "When the electricity tariff is > 0.6 MYR/kWh → set the temperature to 26 °C", enabled: false, disabledReason: "consent revoked" });
  });

  it("checks a draft and builds the policies.save input", () => {
    const d = (over: Partial<AutoDraft>): AutoDraft => ({ ...autoDraft(), name: PEAK_SAVER, unitIds: ["u1"], ...over });
    expect(autoErrors(d({}), { min: 16, max: 30 })).toStrictEqual({});
    expect(autoErrors(d({ name: " ", priority: "101", timezone: "", unitIds: [], value: "-1", celsius: "35" }), { min: 16, max: 30 })).toStrictEqual({
      name: "1–120 characters", priority: "An integer 0–100", timezone: "Required", unitIds: "Choose at least one unit", value: "A value ≥ 0", celsius: "Within 16–30 °C on every target unit",
    });
    expect(autoErrors(d({ celsius: "x" }), null).celsius).toBe("A temperature");
    // an emptied field is an error, not a 0 that is saved
    expect(autoErrors(d({ priority: "", value: " ", celsius: "" }), null)).toStrictEqual({ priority: "An integer 0–100", value: "A value ≥ 0", celsius: "A temperature" });
    expect(autoErrors(d({ priority: "1.5", type: "solar", value: "1e999" }), null)).toStrictEqual({ priority: "An integer 0–100", value: "A value ≥ 0" });
    for (const [priority, celsius] of [["0", "16"], ["100", "30"]] as const) expect(autoErrors(d({ priority, celsius, value: "0", name: "n".repeat(120) }), { min: 16, max: 30 })).toStrictEqual({});
    expect(autoErrors(d({ name: "n".repeat(121), type: "peak", value: "", actionKind: "set_power", celsius: "" }), null)).toStrictEqual({ name: "1–120 characters" });
    // targets whose ranges do not overlap (16–20 and 22–30) accept no setpoint at all; the message says so, not "22–20"
    expect(autoErrors(d({ celsius: "21" }), { min: 22, max: 20 }).celsius).toBe("The target units share no temperature setting");
    expect(autoInput(d({ type: "peak", flag: true, actionKind: "ventilate", level: "mid" }), "p1")).toStrictEqual({
      id: "p1", kind: "automation", name: PEAK_SAVER, unitIds: ["u1"], timezone: "Asia/Kuala_Lumpur", enabled: false, priority: 50, condition: { type: "peak", active: true }, action: { kind: "ventilate", level: "mid" },
    });
    expect(autoDraft(policy({ condition: { type: "occupancy", occupied: false }, action: { kind: "set_fan", fanLevel: "high" } }))).toMatchObject({ type: "occupancy", flag: false, actionKind: "set_fan", level: "high", priority: "60" });
  });

  it("opens a saved policy with its own values and saves them unchanged", () => {
    const conditions: ApiAutoPolicy["condition"][] = [
      { type: "occupancy", occupied: true }, { type: "peak", active: true }, { type: "tariff", operator: "lte", value: 0.4, unit: MYR_PER_KWH }, { type: "solar", operator: "lt", value: 2, unit: "kW" }, { type: "battery", operator: "gte", value: 3, unit: "kW" },
    ];
    const actions: ApiAutoPolicy["action"][] = [
      { kind: "set_power", power: true }, { kind: "set_temperature", celsius: 22 }, { kind: "set_mode", mode: "dry" }, { kind: "set_fan", fanLevel: "mid" }, { kind: "ventilate", level: "high" },
    ];
    expect(conditions.map((condition) => autoInput(autoDraft(policy({ condition }))).condition)).toStrictEqual(conditions);
    expect(actions.map((action) => autoInput(autoDraft(policy({ action }))).action)).toStrictEqual(actions);
  });

  it("builds the evaluation input at the current minute; an empty value is a null fact", () => {
    const input = evaluationInput("occupancy", [{ unitId: "u1", value: "true", quality: "valid" }, { unitId: "u2", value: "", quality: "missing" }], new Date("2026-09-15T01:00:42Z"), "e1");
    expect(input).toStrictEqual({
      eventId: "e1", occurredAt: TEXT_2026_09_15T01_00_00_000Z, phase: "condition", unitIds: ["u1", "u2"],
      facts: [
        { unitId: "u1", metric: "occupied", unit: "boolean", observedAt: TEXT_2026_09_15T01_00_00_000Z, quality: "valid", value: true },
        { unitId: "u2", metric: "occupied", unit: "boolean", observedAt: TEXT_2026_09_15T01_00_00_000Z, quality: "missing", value: null },
      ],
    });
    expect(evaluationInput("tariff", [{ unitId: "u1", value: "0.7", quality: "valid" }], new Date("2026-09-15T01:00:00Z"), "e2").facts[0]).toMatchObject({ metric: "tariff", unit: MYR_PER_KWH, value: 0.7 });
    // + Add fact: another kind for a unit already in the list — the unit is evaluated once, each fact keeps its kind (IR323)
    const both = evaluationInput("tariff", [{ unitId: "u1", value: "0.7", quality: "valid" }, { unitId: "u1", kind: "solar", value: "", quality: "missing" }], new Date("2026-09-15T01:00:00Z"), "e3");
    expect([both.unitIds, both.facts.map((f) => [f.metric, f.unit, f.value, f.quality])]).toStrictEqual([["u1"], [["tariff", MYR_PER_KWH, 0.7, "valid"], ["solar", "kW", null, "missing"]]]);
    expect([reasonWord("missing_data"), reasonWord("a_new_reason"), decisionWord("suppressed"), decisionWord("other"), disabledReasonWord("other")]).toStrictEqual(["missing data — skipped", "a_new_reason", "suppressed", "other", "other"]);
  });
});

describe("HQ automation policies in Malay (IR303)", () => {
  it("words the sentences, groups, checks, reasons and decisions", () => {
    const t = translator("ms");
    expect(`${conditionText({ type: "tariff", operator: "gt", value: 0.6, unit: MYR_PER_KWH }, t)} → ${actionText({ kind: "set_mode", mode: "cool" }, t)}`).toBe("Apabila tarif elektrik > 0.6 MYR/kWh → tukar ke mod sejuk");
    expect([actionText({ kind: "set_power", power: true }, t), actionText({ kind: "set_fan", fanLevel: "mid" }, t)]).toStrictEqual(["hidupkan AC", "tetapkan kipas kepada sederhana"]);
    expect(policyGroups([policy({ unitIds: ["u1", "u2"] })], customerOf, t)[0]?.label).toBe("Merentas pelanggan");
    expect(autoErrors({ ...autoDraft(), name: "", unitIds: [] }, null, t)).toStrictEqual({ name: "1–120 aksara", unitIds: "Pilih sekurang-kurangnya satu unit" });
    expect([reasonWord("restricted", t), decisionWord("selected", t), decisionWord("requested", t), disabledReasonWord("consent_revoked", t)]).toStrictEqual(["disekat oleh sekatan aktif", "dipilih", "diminta", "persetujuan ditarik balik"]);
    expect([reasonWord("superseded"), reasonWord("superseded", t)]).toStrictEqual(["superseded by a schedule starting in the same minute", "digantikan oleh jadual yang bermula pada minit yang sama"]); // IR504
  });
});

describe("evaluationKey", () => {
  // a repeated Fire reuses its one-time event ID only for the same evaluation; another body under the same key is
  // refused (D04), so a changed condition type must make a new event (IR704)
  const occupied: FactRow = { unitId: "u1", value: "true", quality: "valid" };
  const rows: FactRow[] = [occupied];
  it("is the same for the same evaluation", () => {
    expect(evaluationKey("occupancy", rows)).toBe(evaluationKey("occupancy", [{ ...occupied }]));
  });
  it("changes with the policy's condition type for a fact without its own kind", () => {
    expect(evaluationKey("peak", rows)).not.toBe(evaluationKey("occupancy", rows));
  });
  it("does not follow the policy's type for a fact with its own kind, and follows its value", () => {
    const tariff: FactRow = { unitId: "u1", kind: "tariff", value: "0.5", quality: "valid" };
    const own: FactRow[] = [tariff];
    expect(evaluationKey("peak", own)).toBe(evaluationKey("occupancy", own));
    expect(evaluationKey("peak", own)).not.toBe(evaluationKey("peak", [{ ...tariff, value: "0.6" }]));
  });
});
