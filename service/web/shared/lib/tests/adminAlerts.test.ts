import { describe, expect, it } from "vitest";
import {
  attachBackHref,
  adminAlertRows, alertPolicyInput, conditionErrors, copyable, defaultRulesInput, HQ_METRICS, blankPolicyDraft as blankPolicyDraft, policyChanges, policyErrors, policyRows, recoveryError, ruleChanges, settingText,
  testOutcome, type ApiAdminAlert, type ApiPolicy, type NotificationDecision,
} from "@ac/web/lib/adminAlerts";
import { i18nOf } from "@ac/web/lib/i18n";
import { must } from "./must";

const ASIA_TOKYO = "Asia/Tokyo";
const TEMPERATURE = "temperature";
const BEDROOM_AC = "Bedroom AC";
const DEMO_CUSTOMER_A = "Demo Customer A";
const DEFAULT_ALERT = "default_alert";
const DEFAULT_POLICY = "Default policy";
const CUSTOMER_A = "customer-a";
const REFRIGERANT_PRESSURE = "refrigerant_pressure";
const HQ_OPERATOR = "hq-operator";
const REFRIGERANT_LOW_PRESSURE = "refrigerant_low_pressure";
const REFRIGERANT_LOW_PRESSURE_2 = "Refrigerant low pressure";
const AC_OFFLINE = "ac_offline";
const HEARTBEAT_GAP = "heartbeat_gap";
const SUPPRESSED = "suppressed";

const MS = i18nOf({ locale: "ms", timeZone: ASIA_TOKYO });
const NOW = Date.parse("2026-09-14T01:00:00Z"); // 09:00 in Kuala Lumpur
const alert = (over: Partial<ApiAdminAlert>): ApiAdminAlert => {
  return {
    id: "alert-1", version: 1, unitId: "u1", policyId: "pol-1", type: TEMPERATURE, severity: "warning", status: "open", causeCode: "window_open", evidenceKind: "inferred",
    evidenceText: "cooling load rose", observedAt: "2026-09-14T00:50:00Z", evidenceIds: [], detectedAt: "2026-09-14T00:55:00Z", acknowledgedAt: null, resolvedAt: null, resolutionReason: null, ...over,
  };
};
const units = [{ id: "u1", displayName: BEDROOM_AC, customerOrgId: "org-a" }];
const customers = [{ id: "c-a", name: DEMO_CUSTOMER_A, organizationId: "org-a" }];
const policy = (over: Partial<ApiPolicy>): ApiPolicy => {
  return {
    id: "pol-1", version: 2, kind: "alert", name: "Bedroom too hot", unitIds: ["u1", "u2"], timezone: "Asia/Kuala_Lumpur", enabled: true, priority: 50, customerId: "c-a",
    recipientMembershipIds: ["m-1"], channels: ["inApp"], escalateAfterMinutes: 60, cooldownMinutes: 5, metric: TEMPERATURE, operator: "gte", threshold: 30, recoveryThreshold: 28, durationSeconds: 60, severity: "warning", ...over,
  };
};

/** n recipients of a policy. */
const people = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `m-${String(k)}`, label: "", role: "" }));
describe("HQ alerts and alert policies", () => {
  it("orders the alerts unresolved first and tells each one's story", () => {
    const rows = adminAlertRows([alert({ id: "a-res", status: "resolved", resolvedAt: "2026-09-14T00:58:00Z", resolutionReason: "window closed" }), alert({ id: "a-crit", severity: "critical", causeCode: "unknown" }), alert({})],
      units, customers, [policy({})], NOW);
    expect(rows.map((r) => [r.id, r.state, r.st])).toStrictEqual([["a-crit", "open", "Open"], ["alert-1", "open", "Open"], ["a-res", "resolved", "Resolved"]]);
    const r = must(rows[1]);
    expect([r.title, r.time, r.meta, r.unit, r.evidence, r.cause, r.observed, r.detected, r.evidenceRecords]).toStrictEqual([
      "Possible open window", "today 8:55 am MYT", "Demo Customer A · Bedroom AC · Bedroom too hot", "Bedroom AC · u1", "inferred — “cooling load rose”", "window_open (suspected)",
      "14 Sept 2026, 8:50 am MYT", "14 Sept 2026, 8:55 am MYT", "none attached",
    ]);
    expect(r.timeline.map((x) => x.title)).toStrictEqual(["Alert detected", "Waiting for acknowledgement"]);
    expect([rows[0]?.cause, rows[2]?.timeline.at(-1)]).toStrictEqual(["not determined", { time: "today 8:58 am MYT", title: "Resolved", detail: "window closed", tone: "ok" }]);
    const ack = must(adminAlertRows([alert({ status: "acknowledged", acknowledgedAt: "2026-09-14T00:57:00Z", evidenceIds: ["e1", "e2"], policyId: null })], [], [], [], NOW)[0]);
    expect([ack.meta, ack.evidenceRecords, ack.timeline.map((x) => x.title)]).toStrictEqual(["unknown customer · u1 · no policy", "2 attached", ["Alert detected", "Acknowledged", "Acknowledged — waiting for resolution"]]);
    // the links of the detail: the unit and its customer (customers.id), and whether a policy or an inference raised it (IR318)
    expect([r.unitId, r.customerId, r.policyless, r.inferred]).toStrictEqual(["u1", "c-a", false, true]);
    expect([ack.customerId, ack.policyless]).toStrictEqual([null, true]);
    expect(adminAlertRows([alert({ evidenceKind: "inspection" })], units, customers, [], NOW)[0]?.inferred).toBe(false);
  });

  it("lists the policies, the default first, with their condition in words", () => {
    const rows = policyRows([policy({}), policy({ id: "def", kind: DEFAULT_ALERT, name: DEFAULT_POLICY, customerId: null, rules: [{ ruleKey: "co2", name: "CO₂" }] }), policy({ id: "auto", kind: "automation" })],
      customers, [{ id: "m-1", displayName: CUSTOMER_A, role: "client" }]);
    expect(rows.map((r) => [r.name, r.group, r.sub, r.units])).toStrictEqual([
      [DEFAULT_POLICY, "DEFAULT · ON EVERY UNIT", "1 rule · ventilation (CO₂, PM2.5) + fault causes", "every unit"], ["Bedroom too hot", "DEMO CUSTOMER A", "Temperature ≥ 30 °C for 60 s", "2 units"],
    ]);
    expect(rows[1]?.recipients).toStrictEqual([{ id: "m-1", label: CUSTOMER_A, role: "client" }]);
    expect(alertPolicyInput(must(rows[1]))).toMatchObject({ id: "pol-1", kind: "alert", recoveryThreshold: 28, durationSeconds: 60, recipientMembershipIds: ["m-1"] });
  });

  it("checks the policy form and offers only the metrics the Core API accepts", () => {
    const p = must(policyRows([policy({})], customers, [])[0]);
    expect(policyErrors(p)).toStrictEqual({});
    expect(policyErrors({ ...p, name: " ", duration: 0, cooldown: 2000, escalate: 0, recovery: 31 })).toStrictEqual({
      name: "1–120 characters", duration: "Duration must be 1–86400 s", cooldown: "1–1440", escalate: "1–1440", recovery: "Recovery 31 must be below the 30 threshold (direction for ≥)",
    });
    expect([recoveryError("lte", 350, 380), recoveryError("lt", 350, 300)]).toStrictEqual([undefined, "Recovery 300 must be above the 350 threshold (direction for <)"]);
    expect(HQ_METRICS).toStrictEqual([TEMPERATURE, "humidity", "co2", "pm25", REFRIGERANT_PRESSURE, "vibration", "power"]); // IR66 item 3
    // IR120 item 3: a whole priority 0–100 and 1–20 recipients
    expect(policyErrors({ ...p, priority: 50.5, recipients: [] })).toStrictEqual({ priority: "A whole number 0–100", recipients: "Add at least one recipient" });
    expect(policyErrors({ ...p, priority: 101, recipients: Array.from({ length: 21 }, (_, n) => ({ id: `m-${String(n)}`, label: "", role: "" })) })).toStrictEqual({ priority: "A whole number 0–100", recipients: "At most 20 recipients" });
    // cooldown and escalation are whole minutes, as the Core API's integers (IR688)
    expect(policyErrors({ ...p, cooldown: 1.5, escalate: 59.9 })).toStrictEqual({ cooldown: "A whole number 1–1440", escalate: "A whole number 1–1440" });
    // “Only if …”: at least one day and two different HH:mm times (IR120 item 3)
    const win = (weekdays: number[], startLocal: string, endLocal: string) => policyErrors({ ...p, activeWindow: { weekdays, startLocal, endLocal } }).activeWindow;
    expect([win([1, 2, 3, 4, 5], "08:00", "19:00"), win([6, 7], "22:00", "06:00")]).toStrictEqual([undefined, undefined]); // past midnight is allowed
    for (const bad of [win([], "08:00", "19:00"), win([1], "08:00", "08:00"), win([1], "8:00", "19:00"), win([1], "08:00", "24:00")]) expect(bad).toBe("Pick at least one day and two different times.");
  });

  // each limit taken at its edge and refused one past it, as the Core API's constants are (IR1014)
  it("takes each limit of the policy form at its edge, as the Core API does", () => {
    const p = must(policyRows([policy({})], customers, [])[0]);
    const fields = (over: Partial<typeof p>) => Object.keys(policyErrors({ ...p, ...over }));
    const edges: Partial<typeof p>[] = [
      { name: "x".repeat(120) }, { name: "😀".repeat(120) }, { priority: 0 }, { priority: 100 }, { recipients: people(20) }, { recipients: people(1) },
      { duration: 1 }, { duration: 86_400 }, { cooldown: 1 }, { cooldown: 1440 }, { escalate: 1 }, { escalate: 1440 },
    ];
    expect(edges.map((over) => fields(over))).toStrictEqual(edges.map(() => []));
    const past: [Partial<typeof p>, string][] = [
      [{ name: "x".repeat(121) }, "name"], [{ priority: -1 }, "priority"], [{ duration: 86_401 }, "duration"], [{ cooldown: 0 }, "cooldown"], [{ escalate: 1441 }, "escalate"],
    ];
    expect(past.map(([over]) => fields(over))).toStrictEqual(past.map(([, field]) => [field]));
    // a recovery equal to the threshold clears nothing: refused in both directions, as the Core API does
    expect([recoveryError("gte", 30, 30), recoveryError("gt", 30, 29.9), recoveryError("lte", 30, 30), recoveryError("lt", 30, 30.1)].map((e) => e === undefined)).toStrictEqual([false, true, false, true]);
  });

  it("names who made a policy and the units it is attached to (Figma 38:5, IR345)", () => {
    const [r] = policyRows([policy({ ownerMembershipId: "m-hq" })], customers, [{ id: "m-hq", displayName: HQ_OPERATOR, role: "admin" }], undefined, [{ id: "u1", displayName: BEDROOM_AC }]);
    expect([r?.madeBy, r?.unitIds, r?.unitNames]).toStrictEqual([HQ_OPERATOR, ["u1", "u2"], [BEDROOM_AC, "u2"]]); // a unit the list does not hold keeps its ID
    expect(policyRows([policy({ ownerMembershipId: "m-gone" })], customers, [])[0]?.madeBy).toBe(""); // members unreadable
  });

  it("starts a new policy as DD-A05 says and creates it without an id (IR345)", () => {
    const d = blankPolicyDraft({ id: "c-a", name: DEMO_CUSTOMER_A }, ASIA_TOKYO);
    expect([d.id, d.version, d.kind, d.customerId, d.group, d.timezone, d.on, d.priority, d.channels, d.recipients, d.unitIds]).toStrictEqual(["", 0, "alert", "c-a", "DEMO CUSTOMER A", ASIA_TOKYO, false, 50, ["inApp"], [], []]);
    expect(policyErrors(d)).toStrictEqual({ name: "1–120 characters", recipients: "Add at least one recipient" });
    const input = alertPolicyInput({ ...d, name: "Too hot", recipients: [{ id: "m-1", label: CUSTOMER_A, role: "client" }] });
    expect(input).not.toHaveProperty("id");
    expect(input).toStrictEqual({
      kind: "alert", name: "Too hot", timezone: ASIA_TOKYO, enabled: false, priority: 50, customerId: "c-a", metric: TEMPERATURE, operator: "gte", threshold: 30, recoveryThreshold: 28,
      durationSeconds: 60, activeWindow: null, severity: "warning", recipientMembershipIds: ["m-1"], channels: ["inApp"], escalateAfterMinutes: 60, cooldownMinutes: 5,
    });
  });

  it("names what a draft changes against the saved policy", () => {
    const p = must(policyRows([policy({})], customers, [{ id: "m-1", displayName: CUSTOMER_A, role: "client" }])[0]);
    expect(policyChanges(p, p)).toStrictEqual([]);
    expect(policyChanges({ ...p, channels: ["inApp"] }, { ...p, channels: ["inApp"] })).toStrictEqual([]);
    expect(policyChanges({ ...p, on: false, threshold: 31, recipients: [], channels: ["email", "inApp"], escalate: 30 }, p)).toStrictEqual(["Enabled", "Condition", "Recipients", "Channels", "Escalation"]);
    expect(policyChanges({ ...p, channels: ["email", "inApp"] }, { ...p, channels: ["inApp", "email"] })).toStrictEqual([]); // the order of the channels does not matter
    expect(policyChanges({ ...p, name: "x", cooldown: 9 }, p, MS.t)).toStrictEqual(["Nama", "Tempoh bertenang"]);
    const office = { ...p, activeWindow: { weekdays: [1, 2, 3, 4, 5], startLocal: "08:00", endLocal: "19:00" } };
    expect([policyChanges(office, p), policyChanges({ ...office, activeWindow: { ...office.activeWindow, weekdays: [5, 4, 3, 2, 1] } }, office)]).toStrictEqual([["Active hours"], []]);
  });
});

describe("HQ alerts in Malay with the display time zone (IR292)", () => {
  it("words the alerts and policies, with the times in GMT+9", () => {
    const r = must(adminAlertRows([alert({ status: "acknowledged", acknowledgedAt: "2026-09-14T00:57:00Z" })], units, customers, [policy({})], NOW, MS)[0]);
    expect([r.title, r.st, r.cause, r.evidenceRecords]).toStrictEqual(["Kemungkinan tingkap terbuka", "Diakui", "window_open (disyaki)", "tiada dilampirkan"]);
    expect([r.time, r.detected]).toStrictEqual(["hari ini 9:55 PG GMT+9", "14 Sep 2026, 9:55 PG GMT+9"]);
    expect(r.timeline.map((x) => x.title)).toStrictEqual(["Amaran dikesan", "Diakui", "Diakui — menunggu penyelesaian"]);
    const p = must(policyRows([policy({})], customers, [{ id: "m-1", displayName: CUSTOMER_A, role: "admin" }], MS.t)[0]);
    expect([p.sub, p.units, p.recipients[0]?.role]).toStrictEqual(["Suhu ≥ 30 °C selama 60 s", "2 unit", "HQ"]);
    expect(policyErrors({ ...p, duration: 0 }, MS.t).duration).toBe("Tempoh mesti 1–86400 s");
  });
});

const defaults = (over: Partial<ApiPolicy> = {}): ApiPolicy => {
  return {
    id: "def", version: 3, kind: DEFAULT_ALERT, name: DEFAULT_POLICY, unitIds: [], timezone: "Asia/Kuala_Lumpur", enabled: true, priority: 0, customerId: null,
    rules: [
      { ruleKey: REFRIGERANT_LOW_PRESSURE, name: REFRIGERANT_LOW_PRESSURE_2, category: "fault", metric: REFRIGERANT_PRESSURE, operator: "lte", threshold: 350, recoveryThreshold: 380, durationSeconds: 120, severity: "critical", activeWindow: null },
      { ruleKey: AC_OFFLINE, name: "AC offline", category: "connection", metric: HEARTBEAT_GAP, operator: "gte", threshold: 15, recoveryThreshold: 1, durationSeconds: 1, severity: "warning", activeWindow: null },
    ],
    ruleSettings: [{ ruleKey: AC_OFFLINE, customerId: "c-b", enabled: false, version: 2, reason: "rooftop unit replaced", changedByMembershipId: "m-hq", updatedAt: "2026-09-25T02:00:00Z" }],
    ...over,
  };
};

describe("the default policy's rules and the customers' switches (DD-A05 item 9, Figma 268:2, IR347)", () => {
  const [p] = policyRows([defaults()], customers, [{ id: "m-hq", displayName: HQ_OPERATOR, role: "admin" }]);

  it("keeps each rule's condition and names who switched a rule for a customer", () => {
    expect(p?.rules.map((r) => [r.ruleKey, r.metric, r.operator, r.threshold, r.recovery, r.duration, r.severity])).toStrictEqual([
      [REFRIGERANT_LOW_PRESSURE, REFRIGERANT_PRESSURE, "lte", 350, 380, 120, "critical"], [AC_OFFLINE, HEARTBEAT_GAP, "gte", 15, 1, 1, "warning"],
    ]);
    expect(p?.settings).toStrictEqual([{ ruleKey: AC_OFFLINE, customerId: "c-b", enabled: false, version: 2, reason: "rooftop unit replaced", by: HQ_OPERATOR, at: "2026-09-25T02:00:00Z" }]);
    expect([settingText(undefined), settingText(p?.settings[0])]).toStrictEqual(["On", "Off · by hq-operator, 25 Sept 2026 (rooftop unit replaced)"]);
    expect(settingText({ ...must(p?.settings[0]), enabled: true, reason: null, by: "" }, MS)).toBe("Hidup · 25 Sep 2026");
  });

  it("copies only a rule whose metric a policy may watch, with its name and condition", () => {
    expect(p?.rules.map((item) => copyable(item))).toStrictEqual([true, false]); // heartbeat_gap is not one of the HQ metrics
    const d = blankPolicyDraft({ id: "c-a", name: DEMO_CUSTOMER_A }, ASIA_TOKYO, p?.rules[0]);
    expect([d.id, d.name, d.metric, d.operator, d.threshold, d.recovery, d.duration, d.severity, d.on, d.timezone, d.customerId]).toStrictEqual(["", REFRIGERANT_LOW_PRESSURE_2, REFRIGERANT_PRESSURE, "lte", 350, 380, 120, "critical", false, ASIA_TOKYO, "c-a"]);
    expect(blankPolicyDraft({ id: "c-a", name: "A" }, "UTC", p?.rules[1]).metric).toBe(TEMPERATURE); // not copyable: the plain draft
  });

  it("checks a rule's condition, names the changed rules and saves all six with their fixed fields", () => {
    expect(conditionErrors(must(p?.rules[0]))).toStrictEqual({});
    expect(conditionErrors({ ...must(p?.rules[0]), recovery: 340, duration: 0 })).toStrictEqual({ duration: "Duration must be 1–86400 s", recovery: "Recovery 340 must be above the 350 threshold (direction for ≤)" });
    const saved = must(p);
    const edited = { ...saved, rules: [{ ...must(saved.rules[0]), threshold: 340 }, must(saved.rules[1])] };
    expect([ruleChanges(edited, saved), ruleChanges(saved, saved)]).toStrictEqual([[REFRIGERANT_LOW_PRESSURE_2], []]);
    expect(defaultRulesInput(edited)).toStrictEqual({
      id: "def", kind: DEFAULT_ALERT, rules: [
        { ruleKey: REFRIGERANT_LOW_PRESSURE, name: REFRIGERANT_LOW_PRESSURE_2, category: "fault", metric: REFRIGERANT_PRESSURE, operator: "lte", threshold: 340, recoveryThreshold: 380, durationSeconds: 120, activeWindow: null, severity: "critical" },
        { ruleKey: AC_OFFLINE, name: "AC offline", category: "connection", metric: HEARTBEAT_GAP, operator: "gte", threshold: 15, recoveryThreshold: 1, durationSeconds: 1, activeWindow: null, severity: "warning" },
      ],
    });
  });
});

const d = (decision: NotificationDecision["decision"], reason: NotificationDecision["reason"] = null): NotificationDecision => ({ unitId: "u1", policyId: "pol-1", decision, reason });

describe("Test with demo data (DD-A05 item 7, IR348)", () => {
  const p = { metric: TEMPERATURE, operator: "gte" as const, threshold: 30 };
  it("words each decision of automations.simulate for the reading", () => {
    expect([testOutcome(d("selected"), p, 30, BEDROOM_AC), testOutcome(d("failed", "no_recipient"), p, 31, BEDROOM_AC)]).toStrictEqual([
      { tone: "ok", text: "30 °C on Bedroom AC raises an alert and notifies the recipients — simulated, nothing is stored." },
      { tone: "crit", text: "An alert, but nobody is notified: no recipient may read Bedroom AC." },
    ]);
    // not due: below the threshold, or meeting it outside the active hours
    expect([testOutcome(d(SUPPRESSED, "not_due"), p, 29.9, BEDROOM_AC).text, testOutcome(d(SUPPRESSED, "not_due"), p, 30, BEDROOM_AC).text]).toStrictEqual([
      "No alert: 29.9 °C does not meet ≥ 30 °C.", "No alert: 30 °C meets ≥ 30 °C, but not within the active hours.",
    ]);
    expect((["disabled", "cooldown", "quality", "owner_forbidden"] as const).map((r) => testOutcome(d(SUPPRESSED, r), p, 30, BEDROOM_AC).tone)).toStrictEqual(["warn", "muted", "warn", "warn"]);
    // within the cooldown, or the default policy's open alert already told (IR600)
    expect(testOutcome(d(SUPPRESSED, "cooldown"), p, 30, BEDROOM_AC).text).toBe("No new notice: one about Bedroom AC already went out — within the cooldown, or for its alert that is still open.");
    expect(testOutcome(null, p, 30, BEDROOM_AC)).toStrictEqual({ tone: "warn", text: "The policy did not run on Bedroom AC — it is no longer attached to it." });
    expect(testOutcome(d(SUPPRESSED, "not_due"), { metric: REFRIGERANT_PRESSURE, operator: "lte", threshold: 350 }, 351, "AC", MS.t).text).toBe("Tiada amaran: 351 kPa tidak memenuhi ≤ 350 kPa.");
  });
});

describe("the way back from a new policy to its unit (UI/UX loop R44)", () => {
  it("goes back only inside /admin/units, with the new policy to tick", () => {
    expect(attachBackHref("/admin/units?customerId=c1&unitId=u1", "p1")).toBe("/admin/units?customerId=c1&unitId=u1&attach=p1");
    expect(attachBackHref("/admin/units", "p1")).toBe("/admin/units?attach=p1");
    expect(attachBackHref("/admin/units?unitId=u1")).toBe("/admin/units?unitId=u1");
    expect(attachBackHref("https://example.com/admin/units", "p1")).toBeNull();
    expect(attachBackHref("//example.com/admin/units", "p1")).toBeNull();
    expect(attachBackHref("/admin/unitsx", "p1")).toBeNull();
    expect(attachBackHref(null, "p1")).toBeNull();
  });
});
