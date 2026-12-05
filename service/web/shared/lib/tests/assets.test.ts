import { describe, expect, it, vi } from "vitest";
import { csvShape,
  changedFields, claimCandidate, conditionText, coverageCsv, coverageKpis, coverageRows, customerRows, defaultRules, errorReportCsv, importMessage, placeOptions, policyLines,
  registerKpis, standing as standingOf, standingMarks, unitDraft, unitErrors, unitHits, unitIndex, unitRows, unitsMatching, type ApiCoverage, type ApiCustomerPolicy, type ApiImportRow, type ApiUnitRow, type Standing,
} from "@ac/web/lib/assets";
import { i18nOf } from "@ac/web/lib/i18n";
import { without } from "@ac/web/lib/omit";

const BEDROOM_AC = "Bedroom AC";
const BEDROOM_TOO_HOT = "Bedroom too hot";
const CUSTOMER_A = "customer-a";

const MS = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
const NOW = new Date("2026-09-14T01:00:00Z"); // 09:00 in Kuala Lumpur
const unit = (over: Partial<ApiUnitRow>): ApiUnitRow => {
  return {
    id: "u1", version: 3, customerOrgId: "org-a", propertyId: "p1", spaceId: "s1", displayName: BEDROOM_AC, modelId: "m1", type: "split", installState: "installed", installedAt: "2026-01-09T16:00:00Z",
    serviceScope: ["indoor", "outdoor"], alertPolicyIds: [], archived: false, capabilityVersion: 2, connection: "online", lastSeenAt: null, warrantyEndsAt: "2027-01-09T16:00:00Z",
    effectivePowerState: "on", activeAlertCount: 0, ...over,
  };
};
const standing = (over: Partial<Standing>): Standing => ({ plans: ["rto"], contracts: 1, contractUnits: 2, overdue: 0, overdueAmount: null, restriction: null, ...over });
const policy = (over: Partial<ApiCustomerPolicy>): ApiCustomerPolicy => {
  return {
    id: "pol-1", version: 1, kind: "alert", name: BEDROOM_TOO_HOT, unitIds: ["u1"], enabled: true, ownerMembershipId: "m-own", metric: "temperature", operator: "gte", threshold: 30, durationSeconds: 60, severity: "warning", ...over,
  };
};
/** A policy as an older answer sends it, without a severity. */
const withoutSeverity = (over: Partial<ApiCustomerPolicy>) => without(policy(over), "severity");

const row = (over: Partial<ApiImportRow>): ApiImportRow => ({ rowNumber: 2, propertyName: "Office A", floorName: "2F", roomName: null, unitName: "AC #2", modelCode: "SPL-100", serial: "SN-1", installedOn: null, warrantyEnd: null, result: "error", messageKey: "error.serialBound", ...over });

const defaults = policy({ id: "def", kind: "default_alert", name: "Default policy", rules: [{ ruleKey: "co2", name: "CO₂ high", metric: "co2", operator: "gte", threshold: 1200, durationSeconds: 900, category: "ventilation" }],
  ruleSettings: [{ ruleKey: "co2", customerId: "c1", enabled: false, version: 2, reason: "office closed", updatedAt: "2026-09-10T02:00:00Z" }] });

const cov = (over: Partial<ApiCoverage>): ApiCoverage => ({ unitId: "u1", customerId: "c1", modelId: "m1", warrantyEndsAt: "2026-10-09T16:00:00Z", contractIds: [], status: "expiring", claimableJobIds: [], ...over });
describe("HQ customers & units", () => {
  it("marks each customer's standing and counts the register", () => {
    expect([standingMarks("inactive", null), standingMarks("active", standing({ overdue: 1, restriction: { id: "r", state: "applied", contractId: "k" } })), standingMarks("active", standing({})), standingMarks("active", standing({ contracts: 0 }))].map((m) => m.map((x) => x.label)))
      .toStrictEqual([["Inactive"], ["Overdue", "Restriction applied"], ["Good standing"], ["No contract"]]);
    // without restriction.read the contracts' activeRestrictionIds still tell that a restriction is active (IR319)
    const k = { id: "k1", customerId: "c-a", unitIds: ["u1"], planType: "rto" as const, startAt: "2026-01-01T00:00:00Z", endAt: "2027-01-01T00:00:00Z", activeRestrictionIds: ["r1"] };
    expect(standingOf("c-a", [k], [], null, NOW).restriction).toStrictEqual({ id: "r1", state: "active", contractId: "k1" });
    expect(standingMarks("active", standingOf("c-a", [k], [], null, NOW)).map((m) => m.label)).toStrictEqual(["Restriction active"]);
    expect(standingOf("c-a", [k], [], [], NOW).restriction).toBeNull(); // with restriction.read the restrictions list decides
    // the overdue amount is per currency, never added across currencies (IR707)
    const overdue = [{ id: "i1", contractId: "k1", amountMinor: 12_000, currency: "MYR" as const }, { id: "i2", contractId: "k1", amountMinor: 5000, currency: "USD" as const }];
    expect(standingOf("c-a", [k], overdue, [], NOW).overdueAmount).toBe("120.00 MYR + 50.00 USD");
    expect(standingOf("c-a", [{ ...k, activeRestrictionIds: [] }], [], null, NOW).restriction).toBeNull();
    const rows = customerRows([{ id: "c1", version: 1, name: "Demo Customer A", status: "active", organizationId: "org-a", serviceProfile: "rto", createdAt: "2026-04-01T00:00:00Z" }],
      [{ id: "org-a", version: 2, name: "Customer A Sdn Bhd", kind: "customer", status: "active" }], [], [unit({}), unit({ id: "u2", effectivePowerState: "off" })], () => null);
    expect([rows[0]?.since, rows[0]?.operation, rows[0]?.billingName]).toStrictEqual(["Apr 2026", "50.0%", "Customer A Sdn Bhd"]);
    expect(registerKpis(rows, [unit({}), unit({ id: "u2", effectivePowerState: "unknown" })])).toMatchObject({ customers: 1, propertyNames: "none yet", power: "Running 1 · Stopped 0 · Unknown 1" });
  });

  it("finds an AC by its name or room across customers, for HQ's register search (IR912)", () => {
    const rows = customerRows([{ id: "c1", version: 1, name: "Demo Customer A", status: "active", organizationId: "org-a", serviceProfile: "rto", createdAt: "2026-04-01T00:00:00Z" }],
      [{ id: "org-a", version: 2, name: "Customer A Sdn Bhd", kind: "customer", status: "active" }], [], [], () => null);
    const props = [{ id: "p1", version: 1, customerOrgId: "org-a", kind: "office" as const, name: "Mock fleet", address: null, accessInstructions: null, location: null, geofenceRadiusMeters: null, archived: false, updatedAt: "2026-09-01T00:00:00Z" }];
    const spaces = [{ id: "f3", version: 1, propertyId: "p1", parentSpaceId: null, kind: "floor" as const, name: "3F", archived: false }, { id: "s1", version: 1, propertyId: "p1", parentSpaceId: "f3", kind: "room" as const, name: "Director's office", archived: false }];
    const index = unitIndex([unit({ displayName: "Mock · tamper detected" }), unit({ id: "u2", displayName: "Lobby AC", spaceId: null }), unit({ id: "u3", archived: true }), unit({ id: "u4", customerOrgId: "org-x" })], props, spaces, rows);
    expect(index).toStrictEqual([
      { id: "u1", name: "Mock · tamper detected", customerId: "c1", customer: "Demo Customer A", place: "Mock fleet › 3F › Director's office" },
      { id: "u2", name: "Lobby AC", customerId: "c1", customer: "Demo Customer A", place: "Mock fleet" },
    ]);
    expect(unitHits(index, "director").hits.map((h) => h.id)).toStrictEqual(["u1"]);
    expect(unitHits(index, " AC ").hits.map((h) => h.id)).toStrictEqual(["u2"]);
    expect(unitHits(index, "o", 1)).toStrictEqual({ hits: [], total: 0 }); // one character is not a search
    expect(unitHits(index, "mock", 1)).toStrictEqual({ hits: [index[1]], total: 2 }); // both are in Mock fleet: by name ("Lobby AC" first), at most max
  });

  it("lists units and checks the unit form", () => {
    const rows = unitRows([unit({ spaceId: null, alertPolicyIds: ["p1", "p2"] })], [], new Map([["m1", "ventilation-demo"]]));
    expect(rows[0]).toMatchObject({ location: "Unassigned", policies: "Default + 2", model: "ventilation-demo v2", power: "running" });
    const d = unitDraft(unit({}));
    expect([d.installedAt, d.warrantyEnd]).toStrictEqual(["2026-01-10", "2027-01-10"]); // Kuala Lumpur days
    expect(unitErrors({ ...d, displayName: " ", installedAt: "2026-09-15", serviceScope: [] }, "2026-09-14")).toStrictEqual({
      displayName: "1–120 characters", installedAt: "An installation date cannot be in the future", serviceScope: "Choose at least one inspection group",
    });
    expect(changedFields(unit({}), { ...d, displayName: "Bedroom AC 2", spaceId: "" })).toStrictEqual(["Name", "Location"]);
    expect(placeOptions([{ id: "p1", version: 1, kind: "home", name: "Home A", address: null, accessInstructions: null, location: null, geofenceRadiusMeters: null, updatedAt: "", units: 0, unassigned: 0, floors: 0, rooms: 0, spaces: [] }], [])[0]?.label).toBe("Home A (no space)");
  });

  it("words the policies' conditions and the default rules", () => {
    expect(conditionText(policy({ activeWindow: { weekdays: [1, 2, 3, 4, 5], startLocal: "08:00", endLocal: "19:00" } }))).toBe("Temperature ≥ 30 °C for 60 s, weekdays 08:00–19:00 → Warning");
    expect(conditionText(withoutSeverity({ metric: "heartbeat_gap", threshold: 10, activeWindow: { weekdays: [1, 3], startLocal: "22:00", endLocal: "06:00" } }))).toBe("No heartbeat for 10 min, Mon, Wed 22:00–06:00");
    expect(defaultRules(defaults)[0]).toMatchObject({ condition: "CO₂ ≥ 1200 ppm for 15 min", enabled: false, note: "Off since 10 Sept 2026 · office closed" });
    expect(policyLines([policy({}), defaults], ["u1"], () => CUSTOMER_A).map((p) => [p.name, p.type, p.condition, p.madeBy])).toStrictEqual([
      ["Default policy", "Default", "1 rule · 0 on for this customer", "HQ (template)"], [BEDROOM_TOO_HOT, "Temperature", "Temperature ≥ 30 °C for 60 s → Warning", CUSTOMER_A],
    ]);
    // the default policy's system name in the display language; a policy's own name as written (IR499)
    expect(policyLines([policy({}), defaults], ["u1"], () => CUSTOMER_A, i18nOf({ locale: "ms", timeZone: "UTC" })).map((p) => p.name)).toStrictEqual(["Polisi lalai", BEDROOM_TOO_HOT]);
  });

  // the branches the mutation run found no test for (IR1010)
  it("counts a customer's own units, running, known and alerting, and stands without its billing organisation", () => {
    const customer = { id: "c1", version: 1, name: "Demo Customer A", status: "active" as const, organizationId: "org-a", serviceProfile: "rto" as const, createdAt: "2026-04-01T00:00:00Z" };
    const units = [unit({ activeAlertCount: 2 }), unit({ id: "u2", effectivePowerState: "off", activeAlertCount: 1 }), unit({ id: "u3", effectivePowerState: "unknown" }), unit({ id: "u4", customerOrgId: "org-x", activeAlertCount: 5 })];
    const [c] = customerRows([customer], [], [], units, () => null);
    expect([c?.units, c?.running, c?.known, c?.alerts, c?.operation]).toStrictEqual([3, 1, 2, 3, "50.0%"]);
    expect([c?.billingName, c?.orgVersion, c?.orgStatus]).toStrictEqual(["", null, "active"]);
  });

  it("lists the default policy first, then by name, with this customer's units and rules on", () => {
    const second = { ruleKey: "temp", name: "Too hot", metric: "temperature", operator: "gte" as const, threshold: 32, durationSeconds: 600, category: "comfort" };
    const both = { ...defaults, rules: [...(defaults.rules ?? []), second] };
    const lines = policyLines([policy({ id: "z", name: "Zone hot", unitIds: ["u1", "u2", "u9"] }), policy({ id: "a", name: "Attic hot" }), both], ["u1", "u2"], () => CUSTOMER_A);
    expect(lines.map((p) => [p.id, p.condition, p.units])).toStrictEqual([
      ["def", "2 rules · 1 on for this customer", 2], ["a", "Temperature ≥ 30 °C for 60 s → Warning", 1], ["z", "Temperature ≥ 30 °C for 60 s → Warning", 2],
    ]);
    // a rule without a setting is on, at version 0, without a note; a setting without a reason has none
    expect(defaultRules(both).map((r) => [r.ruleKey, r.enabled, r.version, r.note])).toStrictEqual([["co2", false, 2, "Off since 10 Sept 2026 · office closed"], ["temp", true, 0, null]]);
    const on = { ...both, ruleSettings: [{ ruleKey: "temp", customerId: "c1", enabled: true, version: 4, reason: null, updatedAt: "2026-09-11T02:00:00Z" }] };
    expect(defaultRules(on).map((r) => [r.enabled, r.note])).toStrictEqual([[true, null], [true, "On since 11 Sept 2026"]]);
  });

  it("shows coverage with Kuala Lumpur warranty days and the import messages", () => {
    const x = { unit: () => ({ name: BEDROOM_AC, place: "Home A" }), customer: () => "Demo Customer A", model: () => "Daikin X", contract: (id: string) => `RTO until ${id}` };
    const rows = coverageRows([cov({}), cov({ unitId: "u2", status: "no_coverage", warrantyEndsAt: null })], x, NOW);
    expect(rows.map((r) => [r.ends, r.endsDate, r.statusText])).toStrictEqual([["10 Oct 2026", "2026-10-10", "Ends in 26 d · no contract"], ["—", "", "No warranty · no contract"]]);
    expect(coverageCsv(rows).split("\n", 2)[1]).toBe("Bedroom AC,u1,Demo Customer A,Daikin X,2026-10-10,,Ends in 26 d · no contract");
    expect(coverageKpis(rows)).toMatchObject({ underWarranty: 1, within30: 1, noCoverage: 1, contractNames: "none" });
    expect([importMessage(row({})), importMessage(row({ messageKey: "warning.importCreatesSpace", result: "warning" })), importMessage(row({ messageKey: null, result: "ready" }))])
      .toStrictEqual(["Serial SN-1 is already bound to another unit.", "“2F” does not exist — it will be created.", "Ready"]);
    expect(errorReportCsv([row({}), row({ rowNumber: 3, result: "ready", messageKey: null })]).split("\n")).toStrictEqual(["row,property,floor,room,unit_name,model_code,serial,result,message", "2,Office A,2F,,AC #2,SPL-100,SN-1,error,Serial SN-1 is already bound to another unit.", ""]);
    expect(claimCandidate({ id: "job-1-aaaa", version: 2, type: "reactive", completedAt: "2026-09-01T03:00:00Z", costs: [] }, [], BEDROOM_AC)).toMatchObject({ completed: "1 Sept 2026", parts: "parts listed in the report", amountMinor: null });
    const claim = (costs: Parameters<typeof claimCandidate>[0]["costs"], part = "Fan") => claimCandidate({ id: "job-1-aaaa", version: 2, type: "reactive", completedAt: null, costs }, [{ name: part, quantity: 1, catalogCode: null }], BEDROOM_AC);
    const [fan, board] = [{ kind: "actual", amountMinor: 8000, currency: "USD" }, { kind: "actual", amountMinor: 500, currency: "USD" }] as const;
    expect(claim([fan, board, { kind: "estimate", amountMinor: 100, currency: "MYR" }])).toMatchObject({ amountMinor: 8500, currency: "USD" });
    expect(claim([fan, { ...board, currency: "MYR" }]).amountMinor).toBeNull(); // two currencies are never added
    expect(claim([], "🌀".repeat(130)).partLabel).toBe("🌀".repeat(120));
  });
});

describe("HQ customers & units in Malay with the display time zone (IR293)", () => {
  it("words the register, units, conditions and coverage", () => {
    expect(standingMarks("active", standing({ restriction: { id: "r", state: "requested", contractId: "k" } }), MS.t).map((m) => m.label)).toStrictEqual(["Sekatan diminta"]);
    expect(registerKpis([], [], MS.t)).toMatchObject({ propertyNames: "belum ada", power: "Berjalan 0 · Berhenti 0 · Tidak diketahui 0" });
    expect(unitRows([unit({ spaceId: null })], [], new Map(), MS.t)[0]).toMatchObject({ location: "Belum ditugaskan", policies: "Lalai" });
    expect(conditionText(policy({ activeWindow: { weekdays: [6, 7], startLocal: "08:00", endLocal: "12:00" } }), MS)).toBe("Suhu ≥ 30 °C selama 60 s, hujung minggu 08:00–12:00 → Peringatan");
    expect(conditionText(withoutSeverity({ durationSeconds: 900, activeWindow: { weekdays: [1, 3], startLocal: "22:00", endLocal: "06:00" } }), MS)).toMatch(/^Suhu ≥ 30 °C selama 15 min, Isn, Rab 22:00–06:00$/);
    const rows = coverageRows([{ unitId: "u1", customerId: "c1", modelId: "m1", warrantyEndsAt: "2026-10-09T16:00:00Z", contractIds: [], status: "expiring", claimableJobIds: [] }],
      { unit: vi.fn(), customer: () => "A", model: () => "M", contract: () => "" }, NOW, MS);
    expect([rows[0]?.ends, rows[0]?.statusText]).toStrictEqual(["10 Okt 2026", "Tamat dalam 26 h · tiada kontrak"]); // the Kuala Lumpur day, in Malay
    expect(unitErrors({ ...unitDraft(unit({})), modelId: "" }, "2026-09-14", MS.t)).toStrictEqual({ modelId: "Pilih model" });
    expect(changedFields(unit({}), { ...unitDraft(unit({})), warrantyEnd: "" }, MS.t)).toStrictEqual(["Tamat waranti"]);
  });
});

// the import file's shape (RFC 4180): quoted commas, doubled quotes and line breaks stay in a cell; CR, LF and CRLF
// end a record; a BOM and blank records are ignored
describe("csvShape", () => {
  it("reads quoted cells and every line ending", () => {
    expect(csvShape('\u{FEFF}a,"b,c","d""e"\r\n1,2,3\n\n4,5,6\n')).toStrictEqual({ header: ["a", "b,c", 'd"e'], rows: 2 });
    expect([csvShape("x\ry\r\nz"), csvShape(""), csvShape('"q\nr",s\n1,2')]).toStrictEqual([{ header: ["x"], rows: 2 }, { header: [], rows: 0 }, { header: ["q\nr", "s"], rows: 1 }]);
  });
});

const placeOf = (u: ApiUnitRow) => (u.spaceId === "s2" ? "Mock fleet › 3F › Director's office" : "Home A › 1F › Bedroom");
// IR801: a complaint names a room ("the director's office is hot"), so the search matches the place as well as the name
describe("units & locations search", () => {
  it("finds units by name or place, ignoring case", () => {
    const us = [unit({ id: "a", displayName: BEDROOM_AC, spaceId: "s1" }), unit({ id: "b", displayName: "Mock · rejects commands", spaceId: "s2" })];
    expect([unitsMatching(us, "DIRECTOR", placeOf), unitsMatching(us, " bedroom ", placeOf), unitsMatching(us, "xyz", placeOf), unitsMatching(us, "", placeOf)].map((r) => r.map((u) => u.id)))
      .toStrictEqual([["b"], ["a"], [], ["a", "b"]]);
  });
});
