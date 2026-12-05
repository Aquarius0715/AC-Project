// Energy analysis (FR-A13, FR-C06, DATA_SOURCE=API): energy.summary and baselines projected for the screens, with the
// IR68 savings wording and the IR44 number rules. Pure code shared by Server Components and client views; texts in the
// display language (`t` / `i`, IR265). Numbers keep the en-MY format, which ms-MY shares.
import { EN, translator, type I18n, type T, textOf } from "@ac/web/lib/i18n";
import type { OpInput } from "@ac/web/lib/opTypes";
import { codePoints } from "@ac/web/lib/text";
import { isBefore } from "@ac/web/lib/order";

const DEMO_FIXED = "demo_fixed";
const KL = "Asia/Kuala_Lumpur";

const en = translator("en");

/** The API's fixed explanation of the actual-data boundary (IR11), shown in the display language like stored evidence
(IR480); a baseline's own boundary text is the user's and stays as written. */
const BOUNDARY_TEXT = "AC equipment input electricity (excludes shared equipment, solar and batteries)";

/** Round half away from zero to `digits` decimals of the value as written (1.005 → 1.01; IR44: never
Number.prototype.toFixed for rounding). Never -0, which Intl shows as "-0.0" (IR265). */
export function roundAway(x: number, digits: number): number {
  if (!Number.isFinite(x)) return x;
  const a = String(Math.abs(x));
  let r: number;
  if (/e/i.test(a)) {
    r = Math.round(Math.abs(x) * 10 ** digits + Number.EPSILON) / 10 ** digits;
  } else {
    const shifted = Math.round(Number(`${a}e${String(digits)}`)); // decimal shift: no binary rounding error
    r = Number(`${String(shifted)}e-${String(digits)}`);
  }
  return r === 0 ? 0 : Math.sign(x) * r;
}
const nf = (digits: number) => new Intl.NumberFormat("en-MY", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** One decimal (energy, percentages, kgCO₂e). */
export const one = (x: number) => nf(1).format(roundAway(x, 1));
/** A baseline's total, or why there is none. */
function baselineValue(b: { baselineKWh: number | null } | null | undefined, tr: T): string {
  if (!b) return tr("No baseline");
  return b.baselineKWh === null ? tr("No value") : `${one(b.baselineKWh)} kWh`;
}
/** Coverage (0–1) as a percentage, rounded as one() rounds, except that coverage below 1 never shows as 100: a
period missing even one reading must not read 100.0% next to the partial-coverage warning. `digits` 0 is whole. */
export function coveragePct(coverage: number, digits: 0 | 1 = 1): string {
  const x = coverage * 100;
  const shown = digits === 1 ? roundAway(x, 1) : Math.round(x);
  const below100 = digits === 1 ? 99.9 : 99; // incomplete coverage never rounds up to 100 %
  const value = coverage < 1 && shown >= 100 ? below100 : shown;
  return digits === 1 ? nf(1).format(value) : String(value);
}
/** An amount in minor units as "120.00 MYR". */
export const amount = (minor: number, currency: string) => `${nf(2).format(roundAway(minor / 100, 2))} ${currency}`;

/** IR68: >0 "Reduction {abs}", <0 "Increase {abs}", 0 "No change 0.0", null "Cannot calculate". */
export function saving(v: number | null, unit: string, fmt: (x: number) => string = one, t: T = en): string {
  if (v === null || !Number.isFinite(v)) return t("Cannot calculate");
  const r = roundAway(v, 1);
  if (r === 0) return t("No change {value}", { value: `${fmt(0)}${unit}` });
  return t(r > 0 ? "Reduction {value}" : "Increase {value}", { value: `${fmt(Math.abs(v))}${unit}` });
}

export type BoundaryId = "ac_input_electricity" | "whole_building_electricity";
/** EnergyBaseline of service-contracts.ts. */
export interface ApiBaseline {
  id: string; version: number; createdAt: string; unitIds: string[]; period: { from: string; to: string }; method: "demo_fixed" | "demo_period_comparison";
  baselineKWh: number | null; quality: { kind: string; coverage: number | null }; boundaryId: BoundaryId; boundary: string; assumptions: string; source: string;
}
/** EnergySummary of service-contracts.ts. */
export interface ApiEnergySummary {
  period: { from: string; to: string }; unitIds: string[];
  totals: { kWh: number | null; amountMinor: number | null; savedKWh: number | null; deltaKWh: number | null; savingPercentage: number | null; savedAmountMinor: number | null; emissionsKg: number | null; savedEmissionsKg: number | null };
  currency: string; baselineRef: { id: string; version: number } | null; factorRef: { id: string; version: number } | null; baselineSnapshot: ApiBaseline | null;
  factorSnapshot: { id: string; version: number; region: string; year: number; kgCO2ePerKWh: number; source: string } | null;
  tariffVersion: string; boundaryId: BoundaryId; boundary: string; coverage: number | null; qualityWarnings: string[];
}

export const klStamp = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { timeZone: KL, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", "");
/** An instant as the datetime-local value in Kuala Lumpur ("2026-09-14T08:00"). */
export const klLocal = (iso: string) => klStamp(iso).replace(" ", "T");
/** A datetime-local value in Kuala Lumpur as an instant. */
export const klInstant = (local: string) => new Date(`${local}:00+08:00`).toISOString();

const warningText: Record<string, string> = {
  partial_coverage: "Partial coverage — some expected readings are missing or invalid",
  baseline_not_comparable: "Baseline not comparable — unit set, boundary, period length or coverage differ, so no difference is shown",
  modeled_baseline: "Modeled baseline — a demo assumption, not a measurement",
  prorated_modeled_baseline: "Modeled baseline prorated to the period",
  factor_missing: "Emission factor missing — emissions cannot be calculated",
  boundary_mismatch: "Boundary differs from the baseline",
};
export const warning = (code: string, t: T = en) => (textOf(warningText, code, t) ?? code);
// The same warnings in a few words, for a badge; a code without a label still reads as words (IR577)
const warningShortText: Record<string, string> = {
  partial_coverage: "Partial coverage", baseline_not_comparable: "Baseline not comparable", modeled_baseline: "Modeled baseline", prorated_modeled_baseline: "Prorated baseline",
  prorated_forecast: "Prorated forecast", factor_missing: "Emission factor missing", boundary_mismatch: "Boundary differs", baseline_unavailable: "Baseline not set", no_units: "No target equipment",
};
export const warningShort = (code: string, t: T = en) => (textOf(warningShortText, code, t) ?? code.replaceAll('_', " "));

export interface SummaryView {
  actual: string; baseline: string; difference: string; percent: string; cost: string; savedCost: string; emissions: string; savedEmissions: string;
  coverage: string; conditions: [string, string][]; warnings: string[]; comparable: boolean; increase: boolean;
  /** the period's average price per kWh (cost ÷ actual), so the cost tile says what it was worked out from (UI/UX loop R137) */
  rate: string | null;
}

/** The figures of an energy.summary as the screens show them; the period is Kuala Lumpur days and says so. */
export function summaryView(s: ApiEnergySummary, i: I18n = EN): SummaryView {
  const { t: tr } = i;
  const t = s.totals;
  const b = s.baselineSnapshot;
  const f = s.factorSnapshot;
  return {
    actual: t.kWh === null ? tr("No valid readings") : `${one(t.kWh)} kWh`,
    baseline: baselineValue(b, tr),
    difference: saving(t.savedKWh, " kWh", one, tr), percent: saving(t.savingPercentage, "%", one, tr),
    cost: t.amountMinor === null ? "—" : amount(t.amountMinor, s.currency),
    rate: t.amountMinor === null || !t.kWh ? null : `${amount(Math.round(t.amountMinor / t.kWh), s.currency)}/kWh`,
    savedCost: t.savedAmountMinor === null ? tr("Cannot calculate") : saving(t.savedAmountMinor, "", (x) => amount(x, s.currency), tr),
    emissions: t.emissionsKg === null ? "—" : `${one(t.emissionsKg)} kgCO₂e`, savedEmissions: saving(t.savedEmissionsKg, " kgCO₂e", one, tr),
    coverage: s.coverage === null ? "—" : `${coveragePct(s.coverage)}%`, comparable: t.savedKWh !== null, increase: (t.savedKWh ?? 0) < 0,
    conditions: [
      [tr("Period"), `${klStamp(s.period.from)} → ${klStamp(s.period.to)} (Asia/Kuala_Lumpur)`],
      [tr("Boundary"), `${s.boundaryId} — ${s.boundary === BOUNDARY_TEXT ? tr(BOUNDARY_TEXT) : s.boundary}`],
      [tr("Baseline"), b ? tr("v{version} · {method} · {from} → {to} · {n} units", { version: b.version, method: b.method, from: klStamp(b.period.from), to: klStamp(b.period.to), n: b.unitIds.length }) : tr("none selected")],
      ...(b ? [[tr("Baseline assumptions"), b.assumptions] as [string, string]] : []),
      [tr("Emission factor"), f ? `${f.region} ${String(f.year)} v${String(f.version)} · ${String(f.kgCO2ePerKWh)} kgCO₂e/kWh · ${f.source}` : tr("missing")],
      [tr("Tariff"), s.tariffVersion], [tr("Coverage"), s.coverage === null ? "—" : tr("{pct}% of expected readings", { pct: coveragePct(s.coverage) })],
    ],
    // no valid reading at all is not "partial": say so rather than "some readings are missing" (UI/UX loop R90)
    warnings: s.qualityWarnings.map((w) => (w === "partial_coverage" && t.kWh === null ? tr("No valid readings in this period — every expected reading is missing or invalid") : warning(w, tr))),
  };
}

export interface BaselineRow { id: string; version: number; method: ApiBaseline["method"]; value: string; units: string; period: string; dates: string; boundaryId: BoundaryId; b: ApiBaseline }
/** The baseline list (DD-A13): value and unit count in the display language; the period stays Kuala Lumpur time. */
export function baselineRows(bs: ApiBaseline[], t: T = en): BaselineRow[] {
  return bs.map((b) => ({
    id: b.id, version: b.version, method: b.method, value: b.baselineKWh === null ? t("no value") : `${one(b.baselineKWh)} kWh`,
    units: t(b.unitIds.length === 1 ? "1 unit" : "{n} units", { n: b.unitIds.length }), period: `${klStamp(b.period.from)} → ${klStamp(b.period.to)}`,
    dates: `${klStamp(b.period.from).slice(0, 10)} → ${klStamp(b.period.to).slice(0, 10)}`, boundaryId: b.boundaryId, b, // the option names its dates (IR586)
  }));
}

/** The baseline form (DD-A13 fields); the Repository assigns versions. */
export interface BaselineDraft { unitIds: string[]; from: string; to: string; method: ApiBaseline["method"]; baselineKWh: string; boundaryId: BoundaryId; boundary: string; assumptions: string; source: string }
export function baselineDraft(b?: ApiBaseline): BaselineDraft {
  return {
    unitIds: b?.unitIds ?? [], from: b ? klLocal(b.period.from) : "", to: b ? klLocal(b.period.to) : "", method: b?.method ?? DEMO_FIXED,
    baselineKWh: b?.baselineKWh === null || b?.baselineKWh === undefined ? "" : String(b.baselineKWh), boundaryId: b?.boundaryId ?? "ac_input_electricity",
    boundary: b?.boundary ?? "", assumptions: b?.assumptions ?? "", source: b?.source ?? "",
  };
}
/** periodError words what is wrong with a period of two dates, or is undefined: an empty period is not an end before its start (IR586). */
export function periodError(from: string, to: string, t: T): string | undefined {
  if (!from || !to) return t("Enter the start and the end");
  return isBefore(from, to) ? undefined : t("The end must be after the start");
}

/** baselines.save rules (IR baselines.save item 3) checked before the call, worded in the display language; the API
checks them again. */
export function baselineErrors(d: BaselineDraft, t: T = en): Record<string, string> {
  const e: Record<string, string> = {};
  if (d.unitIds.length === 0 || d.unitIds.length > 100) e.unitIds = t("Choose 1–100 units");
  const period = periodError(d.from, d.to, t) ?? (Date.parse(klInstant(d.to)) - Date.parse(klInstant(d.from)) > 366 * 24 * 3600 * 1000 ? t("At most 366 days") : undefined);
  if (period) e.period = period;
  if (d.method === DEMO_FIXED && !(d.baselineKWh.trim() !== "" && Number.isFinite(Number(d.baselineKWh)) && Number(d.baselineKWh) >= 0)) e.baselineKWh = t("A value ≥ 0 kWh");
  if (d.method === "demo_period_comparison" && d.boundaryId === "whole_building_electricity") e.boundaryId = t("Period comparison measures AC input electricity only");
  if (codePoints(d.boundary.trim()) === 0 || codePoints(d.boundary) > 500) e.boundary = t("1–500 characters");
  if (codePoints(d.assumptions.trim()) === 0 || codePoints(d.assumptions) > 2000) e.assumptions = t("1–2000 characters");
  if (codePoints(d.source.trim()) === 0 || codePoints(d.source) > 500) e.source = t("1–500 characters");
  return e;
}
export function baselineInput(d: BaselineDraft, id?: string): OpInput<"baselines.save"> {
  const base = { ...(id && { id }), unitIds: d.unitIds, period: { from: klInstant(d.from), to: klInstant(d.to) }, boundaryId: d.boundaryId, boundary: d.boundary.trim(), assumptions: d.assumptions.trim(), source: d.source.trim() };
  // a fixed baseline carries its kWh; a period comparison computes it (the contract's two cases)
  return d.method === DEMO_FIXED ? { ...base, method: DEMO_FIXED, baselineKWh: Number(d.baselineKWh) } : { ...base, method: "demo_period_comparison" };
}
