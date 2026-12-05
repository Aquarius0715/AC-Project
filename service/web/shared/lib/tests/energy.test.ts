import { describe, expect, it } from "vitest";
import { compareRow, dayRanges, periodRange, pickUnits, previousMonth, selectionQuery, topUsers } from "@ac/web/lib/clientEnergy";
import { amount, baselineErrors, baselineRows, coveragePct, one, roundAway, saving, summaryView, warning, type ApiEnergySummary, type BaselineDraft } from "@ac/web/lib/energy";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { must } from "./must";

const TEXT_2026_09_14T01_30_00Z = "2026-09-14T01:30:00Z";
const AC_INPUT_ELECTRICITY = "ac_input_electricity";
const PARTIAL_COVERAGE = "partial_coverage";
const TIDAK_DAPAT_DIKIRA = "Tidak dapat dikira";
const TEXT_2026_09_13T16_00_00_000Z = "2026-09-13T16:00:00.000Z";
const TEXT_2026_09_01T00_00 = "2026-09-01T00:00";
const TEXT_2026_09_12T16_00_00Z = "2026-09-12T16:00:00Z";
const TEXT_2026_09_01_00_00_2026_09_08_00_00 = "2026-09-01 00:00 → 2026-09-08 00:00";

const NOW = new Date("2026-09-14T01:30:20Z"); // Mon 09:30 KL
const summary: ApiEnergySummary = {
  period: { from: "2026-09-07T16:00:00Z", to: TEXT_2026_09_14T01_30_00Z }, unitIds: ["u1", "u2"],
  totals: { kWh: 120.25, amountMinor: 6012, savedKWh: 14.75, deltaKWh: -14.75, savingPercentage: 10.93, savedAmountMinor: 738, emissionsKg: 70.95, savedEmissionsKg: 8.7 },
  currency: "MYR", baselineRef: { id: "b1", version: 2 }, factorRef: { id: "f1", version: 1 },
  baselineSnapshot: {
    id: "b1", version: 2, createdAt: "2026-09-01T00:00:00Z", unitIds: ["u1", "u2"], period: { from: "2026-08-31T16:00:00Z", to: "2026-09-07T16:00:00Z" },
    method: "demo_period_comparison", baselineKWh: 135, quality: { kind: "measured", coverage: 1 }, boundaryId: AC_INPUT_ELECTRICITY, boundary: "AC input", assumptions: "Same week", source: "demo",
  },
  factorSnapshot: { id: "f1", version: 1, region: "MY-Peninsular", year: 2025, kgCO2ePerKWh: 0.59, source: "demo factor" },
  tariffVersion: "TNB-C1-2026", boundaryId: AC_INPUT_ELECTRICITY, boundary: "AC input", coverage: 0.9875, qualityWarnings: [PARTIAL_COVERAGE, "modeled_baseline"],
};
const empty: ApiEnergySummary = {
  ...summary, baselineRef: null, factorRef: null, baselineSnapshot: null, factorSnapshot: null, coverage: null, qualityWarnings: ["factor_missing"],
  totals: { kWh: null, amountMinor: null, savedKWh: null, deltaKWh: null, savingPercentage: null, savedAmountMinor: null, emissionsKg: null, savedEmissionsKg: null },
};

describe("customer energy & cost (FR-C06, FR-C13)", () => {
  it("rounds half away from zero and formats energy and money in en-MY (IR44)", () => {
    expect([roundAway(2.25, 1), roundAway(-2.25, 1), roundAway(1.005, 2), roundAway(0.285, 2), roundAway(0.1 + 0.2, 6), roundAway(1e-7, 1)]).toEqual([2.3, -2.3, 1.01, 0.29, 0.3, 0]);
    expect([Object.is(roundAway(-0.04, 1), 0), roundAway(Infinity, 1)]).toEqual([true, Infinity]);
    expect([one(120.25), one(1234.56), one(-0.04), amount(6012, "MYR"), amount(123_456_789, "MYR")]).toEqual(["120.3", "1,234.6", "0.0", "60.12 MYR", "1,234,567.89 MYR"]);
  });

  it("words a saving as a reduction or an increase, never a negative saving (IR68)", () => {
    expect([saving(null, " kWh"), saving(0.04, " kWh"), saving(12.34, " kWh"), saving(-3.25, "%")]).toEqual(["Cannot calculate", "No change 0.0 kWh", "Reduction 12.3 kWh", "Increase 3.3%"]);
    const t = translator("ms");
    expect([saving(null, "", undefined, t), saving(0, " kWh", undefined, t), saving(12.34, " kWh", undefined, t), saving(-3.25, "%", undefined, t)])
      .toEqual([TIDAK_DAPAT_DIKIRA, "Tiada perubahan 0.0 kWh", "Pengurangan 12.3 kWh", "Peningkatan 3.3%"]);
    expect([warning(PARTIAL_COVERAGE), warning(PARTIAL_COVERAGE, t), warning("a_new_code", t)])
      .toEqual(["Partial coverage — some expected readings are missing or invalid", "Liputan separa — sesetengah bacaan yang dijangka tiada atau tidak sah", "a_new_code"]);
  });

  it("shows the figures and the calculation conditions of a summary", () => {
    const v = summaryView(summary);
    expect(v.rate).toBe("0.50 MYR/kWh"); // 60.12 MYR ÷ 120.25 kWh (UI/UX loop R137)
    expect(summaryView(empty).rate).toBeNull();
    expect([v.actual, v.baseline, v.difference, v.percent, v.cost, v.savedCost, v.emissions, v.savedEmissions, v.coverage, v.comparable, v.increase])
      .toEqual(["120.3 kWh", "135.0 kWh", "Reduction 14.8 kWh", "Reduction 10.9%", "60.12 MYR", "Reduction 7.38 MYR", "71.0 kgCO₂e", "Reduction 8.7 kgCO₂e", "98.8%", true, false]);
    expect(v.conditions).toEqual([
      ["Period", "2026-09-08 00:00 → 2026-09-14 09:30 (Asia/Kuala_Lumpur)"], ["Boundary", "ac_input_electricity — AC input"],
      ["Baseline", "v2 · demo_period_comparison · 2026-09-01 00:00 → 2026-09-08 00:00 · 2 units"], ["Baseline assumptions", "Same week"],
      ["Emission factor", "MY-Peninsular 2025 v1 · 0.59 kgCO₂e/kWh · demo factor"], ["Tariff", "TNB-C1-2026"], ["Coverage", "98.8% of expected readings"],
    ]);
    expect(v.warnings).toEqual(["Partial coverage — some expected readings are missing or invalid", "Modeled baseline — a demo assumption, not a measurement"]);
  });

  it("says no reading at all is valid instead of calling it partial coverage", () => {
    const v = summaryView({ ...summary, totals: { ...summary.totals, kWh: null } });
    expect(v.warnings[0]).toBe("No valid readings in this period — every expected reading is missing or invalid");
  });

  it("words a summary in Malay and keeps the Kuala Lumpur business period named (REV18-035, IR265)", () => {
    const i = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
    const v = summaryView(summary, i);
    expect([v.difference, v.savedCost, v.conditions.map(([k]) => k)]).toEqual([
      "Pengurangan 14.8 kWh", "Pengurangan 7.38 MYR", ["Tempoh", "Sempadan", "Garis dasar", "Andaian garis dasar", "Faktor pelepasan", "Tarif", "Liputan"],
    ]);
    expect([v.conditions[0]?.[1], v.conditions[2]?.[1], v.conditions[6]?.[1]]).toEqual([
      "2026-09-08 00:00 → 2026-09-14 09:30 (Asia/Kuala_Lumpur)", "v2 · demo_period_comparison · 2026-09-01 00:00 → 2026-09-08 00:00 · 2 unit", "98.8% daripada bacaan yang dijangka",
    ]);
    // the API's fixed boundary text is shown in Malay; another text (a user's) stays as written (IR480)
    const api = summaryView({ ...summary, boundary: "AC equipment input electricity (excludes shared equipment, solar and batteries)" }, i);
    expect([api.conditions[1]?.[1], v.conditions[1]?.[1]]).toEqual(["ac_input_electricity — Elektrik input peralatan AC (tidak termasuk peralatan dikongsi, solar dan bateri)", "ac_input_electricity — AC input"]);
    const none = summaryView(empty, i);
    expect([none.actual, none.baseline, none.difference, none.cost, none.savedCost, none.coverage, none.comparable]).toEqual(["Tiada bacaan sah", "Tiada garis dasar", TIDAK_DAPAT_DIKIRA, "—", TIDAK_DAPAT_DIKIRA, "—", false]);
    expect([none.conditions[2]?.[1], none.conditions[3], none.warnings]).toEqual(["tiada yang dipilih", ["Faktor pelepasan", "tiada"], ["Faktor pelepasan tiada — pelepasan tidak dapat dikira"]]);
  });

  it("takes whole Kuala Lumpur days up to the current minute and labels them in the display language (DD-C06)", () => {
    expect(periodRange("today", NOW)).toEqual({ kind: "today", from: TEXT_2026_09_13T16_00_00_000Z, to: "2026-09-14T01:30:00.000Z", days: 1, label: "14 Sept, 00:00 – 14 Sept, 09:30 (1 day) · Asia/Kuala_Lumpur" });
    const i = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
    const week = periodRange("7d", NOW, {}, i);
    expect([week.from, week.days, week.label]).toEqual(["2026-09-07T16:00:00.000Z", 7, "8 Sep, 00:00 – 14 Sep, 09:30 (7 hari) · Asia/Kuala_Lumpur"]);
    expect(periodRange("30d", NOW).from).toBe("2026-08-15T16:00:00.000Z");
    expect([periodRange("custom", NOW, { from: "2026-09-10T00:00", to: "2026-09-09T00:00" }, i).error, periodRange("custom", NOW, { from: "2025-01-01T00:00", to: TEXT_2026_09_01T00_00 }, i).error])
      .toEqual(["Tamat mesti selepas mula", "Paling lama 366 hari"]);
    const custom = periodRange("custom", NOW, { from: TEXT_2026_09_01T00_00 });
    expect([custom.from, custom.to, custom.days, custom.error]).toEqual(["2026-08-31T16:00:00.000Z", "2026-09-14T01:30:00.000Z", 14, undefined]);
    // a hand-edited link: a value that is not a date counts as missing (the default start, the current minute), never a RangeError
    const edited = periodRange("custom", NOW, { from: "abc", to: "2026-13-99T99:99" });
    expect([edited.from, edited.to, edited.days, edited.error]).toEqual(["2026-09-07T16:00:00.000Z", "2026-09-14T01:30:00.000Z", 7, undefined]);
    expect(periodRange("custom", NOW, { from: "", to: "" }).from).toBe("2026-09-07T16:00:00.000Z");
  });

  it("splits the period into Kuala Lumpur days named in the display language (Figma Client 04a)", () => {
    const days = dayRanges(TEXT_2026_09_12T16_00_00Z, TEXT_2026_09_14T01_30_00Z);
    expect(days).toEqual([{ label: "Sun 13", from: TEXT_2026_09_12T16_00_00Z, to: TEXT_2026_09_13T16_00_00_000Z }, { label: "Mon 14", from: TEXT_2026_09_13T16_00_00_000Z, to: TEXT_2026_09_14T01_30_00Z }]);
    expect(dayRanges(TEXT_2026_09_12T16_00_00Z, TEXT_2026_09_14T01_30_00Z, "ms").map((d) => d.label)).toEqual(["Ahd 13", "Isn 14"]);
    expect(dayRanges("2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z")).toHaveLength(31);
  });

  it("compares a unit with its baseline, or says why it cannot (Figma Client 04b)", () => {
    expect(compareRow("u1", "Lobby", summary)).toEqual({ unitId: "u1", name: "Lobby", actual: "120.3", baseline: "135.0", difference: "Reduction 14.8 kWh · Reduction 10.9%", tone: "ok", coverage: "98.8%" });
    const t = translator("ms");
    const up = compareRow("u1", "Lobby", { ...summary, totals: { ...summary.totals, savedKWh: -2, savingPercentage: -1.5 } }, t);
    expect([up.difference, up.tone]).toEqual(["Peningkatan 2.0 kWh · Peningkatan 1.5%", "warn"]);
    const zero = { ...summary, baselineSnapshot: { ...must(summary.baselineSnapshot), baselineKWh: 0 } };
    expect([
      compareRow("u1", "Lobby", empty, t).difference, compareRow("u1", "Lobby", { ...summary, totals: { ...summary.totals, savedKWh: null } }, t).difference, compareRow("u1", "Lobby", zero, t).difference,
    ]).toEqual(["Tiada garis dasar untuk unit ini", "Tidak dapat dikira — garis dasar tidak setanding", "Tidak dapat dikira — garis dasar ialah 0"]);
    expect([compareRow("u1", "Lobby", empty).actual, compareRow("u1", "Lobby", empty).tone]).toEqual(["—", "muted"]);
  });

  it("takes the URL's units, else the first by name on both Energy & cost and Offsets", () => {
    const units = [{ id: "u3", displayName: "Meeting room AC" }, { id: "u1", displayName: "Bedroom AC" }, { id: "u2", displayName: "Lobby AC" }];
    expect([pickUnits(units, undefined), pickUnits(units, "u2,u9,u2,u3"), pickUnits(units, "u9"), pickUnits([], undefined)]).toEqual([["u1"], ["u2", "u3"], ["u1"], []]);
    expect(pickUnits([...units, { id: "u4", displayName: "A" }, { id: "u5", displayName: "B" }], "u1,u2,u3,u4,u5")).toEqual(["u1", "u2", "u3", "u4"]);
  });

  it("carries the selection to the offsets page as URL parameters (FR-C13)", () => {
    expect(selectionQuery({ unitIds: ["u1", "u2"], period: "7d", baselineId: "b1" })).toBe("unitIds=u1%2Cu2&period=7d&baselineId=b1");
    expect(selectionQuery({ unitIds: ["u1"], period: "custom", from: TEXT_2026_09_01T00_00, to: "2026-09-08T00:00" })).toBe("unitIds=u1&period=custom&from=2026-09-01T00%3A00&to=2026-09-08T00%3A00");
  });
});

describe("HQ energy baselines in the display language (IR296)", () => {
  it("words the baseline list and the form checks; the period stays Kuala Lumpur time", () => {
    const b = must(summary.baselineSnapshot);
    const ms = translator("ms");
    expect(baselineRows([b, { ...b, id: "b2", unitIds: ["u1"], baselineKWh: null }]).map((r) => [r.value, r.units, r.period])).toEqual([
      ["135.0 kWh", "2 units", TEXT_2026_09_01_00_00_2026_09_08_00_00], ["no value", "1 unit", TEXT_2026_09_01_00_00_2026_09_08_00_00],
    ]);
    expect(baselineRows([{ ...b, baselineKWh: null }], ms).map((r) => [r.value, r.units, r.period])).toEqual([["tiada nilai", "2 unit", TEXT_2026_09_01_00_00_2026_09_08_00_00]]);
    const draft: BaselineDraft = { unitIds: [], from: "2026-09-08T00:00", to: TEXT_2026_09_01T00_00, method: "demo_period_comparison", baselineKWh: "", boundaryId: "whole_building_electricity", boundary: "", assumptions: "x", source: "" };
    expect(baselineErrors(draft, ms)).toEqual({
      unitIds: "Pilih 1–100 unit", period: "Tamat mesti selepas mula", boundaryId: "Perbandingan tempoh mengukur elektrik input AC sahaja", boundary: "1–500 aksara", source: "1–500 aksara",
    });
    expect(baselineErrors({ ...draft, unitIds: ["u1"], from: "2025-01-01T00:00", to: TEXT_2026_09_01T00_00, method: "demo_fixed", baselineKWh: "-1", boundaryId: AC_INPUT_ELECTRICITY, boundary: "AC", source: "demo" }))
      .toEqual({ period: "At most 366 days", baselineKWh: "A value ≥ 0 kWh" });
    // an empty period asks for both ends instead of saying the end is before the start; the option names its dates (IR586)
    expect([baselineErrors({ ...draft, from: "", to: "" }).period, baselineErrors({ ...draft, from: "", to: "" }, ms).period]).toEqual(["Enter the start and the end", "Masukkan masa mula dan tamat"]);
    expect(baselineRows([b]).map((r) => r.dates)).toEqual(["2026-09-01 → 2026-09-08"]);
  });

  it("never shows coverage below full as 100 (one reading missing is not 100.0%)", () => {
    expect([coveragePct(1), coveragePct(0.99996), coveragePct(0.9875), coveragePct(0.996, 0), coveragePct(1, 0)]).toEqual(["100.0", "99.9", "98.8", "99", "100"]);
  });
});

describe("the month before now", () => {
  // the report export lists the months from last month back; "last month" is the Kuala Lumpur month before the one the
  // reader is in, so from 16:00 UTC on the last day of a month, when Kuala Lumpur is already in the next one, it is
  // that month (IR679)
  it("is the month before the Kuala Lumpur month", () => {
    expect(previousMonth(new Date("2026-11-15T04:00:00Z"))).toBe("2026-10");
    expect(previousMonth(new Date("2026-05-01T00:00:00Z"))).toBe("2026-04");
    expect(previousMonth(new Date("2026-01-20T10:00:00Z"))).toBe("2025-12");
  });

  it("follows Kuala Lumpur at the end of a month, where UTC is still in the old one", () => {
    expect(previousMonth(new Date("2026-12-31T20:00:00Z"))).toBe("2026-12"); // Kuala Lumpur: 2027-01-01 04:00
    expect(previousMonth(new Date("2026-11-30T17:00:00Z"))).toBe("2026-11"); // 2026-12-01 01:00
    expect(previousMonth(new Date("2026-03-31T16:30:00Z"))).toBe("2026-03"); // 2026-04-01 00:30
    expect(previousMonth(new Date("2026-03-31T15:59:00Z"))).toBe("2026-02"); // 2026-03-31 23:59, still March
    // the user's time zone, where the Core API ends the report's month (IR1016): 00:30 on 1 April in Kuala Lumpur is still
    // March in Jakarta, so March has not ended there; Tokyo is past it already
    expect(previousMonth(new Date("2026-03-31T16:30:00Z"), "Asia/Jakarta")).toBe("2026-02");
    expect(previousMonth(new Date("2026-03-31T15:30:00Z"), "Asia/Tokyo")).toBe("2026-03");
  });
});

// IR803: which AC to review first — the highest measured use, with its share of what was measured
describe("highest use", () => {
  it("ranks the units with measured energy, highest first, and gives each its share", () => {
    const rows = [
      { unitId: "a", name: "Lobby AC", kWh: 30, coverage: 1 }, { unitId: "b", name: "Bedroom AC", kWh: 10, coverage: 0.5 },
      { unitId: "c", name: "No readings", kWh: null, coverage: null }, { unitId: "d", name: "Off all week", kWh: 0, coverage: 1 }, { unitId: "e", name: "Atrium AC", kWh: 10, coverage: 1 },
    ];
    expect(topUsers(rows).map((r) => [r.unitId, r.share])).toStrictEqual([["a", 0.6], ["e", 0.2], ["b", 0.2]]);
    expect(topUsers(rows, 1).map((r) => r.unitId)).toStrictEqual(["a"]);
    expect(topUsers([])).toStrictEqual([]);
  });
});
