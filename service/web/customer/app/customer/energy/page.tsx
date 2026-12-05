// /customer/energy (FR-C06, FR-C16, SCR-C06): in API mode a Server Component reads the customer's units.list and
// baselines.list (only baselines whose units are all the customer's, IR90) and, for the URL selection, energy.summary
// for the period with the chosen baseline, one energy.summary per Kuala Lumpur day for the daily chart and, when
// comparing units, one per unit (and per unit and day for at most 7 days), and one per unit of the customer for the
// Highest use ranking (IR803). The export modal is energy.exportReport and,
// for the monthly copy, preferences.update. URL keys: unitIds (up to 4), period (today, 7d, 30d, custom), from, to
// (custom, KL datetime-local), baselineId ("none" for no baseline). Texts in the user's display language (IR265); the
// periods stay Kuala Lumpur days. The Phase 1A demo keeps the fixtures.
import { connection } from "next/server";
import { actionMessage } from "@ac/web/lib/actionMessage";
import { apiMode, coreAll, coreDisplay, coreNow, coreOp, CoreError } from "@ac/web/lib/dal";
import { i18nOf } from "@ac/web/lib/i18n";
import { summaryView, type ApiBaseline, type ApiEnergySummary } from "@ac/web/lib/energy";
import { baselineLabel, baselinesFor, compareRow, dayRanges, periodKinds, periodRange, pickUnits, previousMonth, selectionQuery, topUsers } from "@ac/web/lib/clientEnergy";
import { EnergyDemo } from "./_components/energy-demo";
import { EnergyView, type EnergyLive } from "./_components/energy-view";
import { queryReader } from "@ac/web/lib/searchParams";
import { orNull } from "@ac/web/lib/promises";


export default async function CustomerEnergyPage({ searchParams }: Readonly<PageProps<"/customer/energy">>) {
  interface Preferences { locale: string; timezone: string; monthlyReportEmail: boolean }
  interface Unit { id: string; displayName: string }
  await connection();
  if (!apiMode()) return <EnergyDemo />;
  const sp = await searchParams;
  const one = queryReader(sp);
  const [now, units, baselines, properties, prefs, display] = await Promise.all([
    coreNow(), coreAll<Unit>("units.list"), coreAll<ApiBaseline>("baselines.list"), coreAll<{ id: string; name: string }>("properties.list"),
    orNull(coreOp<Preferences>("preferences.get", {})), coreDisplay(),
  ]);
  const i = i18nOf(display);
  const own = units.map((u) => ({ id: u.id, name: u.displayName })).toSorted((a, b) => a.name.localeCompare(b.name));
  const kind = periodKinds.find((k) => k === one("period")) ?? "7d";
  const period = periodRange(kind, now, { from: one("from"), to: one("to") }, i);
  const sum = (u: string[], from: string, to: string, b?: string) => coreOp<ApiEnergySummary>("energy.summary", { from, to, unitIds: u, ...(b && { baselineId: b }) });
  // which AC used the most in the period (IR803): one summary per unit, alongside the others; a unit whose summary
  // fails is only left out of the ranking
  const ranking = period.error ? Promise.resolve([]) : Promise.all(own.map(async (u) => { const s = await orNull(sum([u.id], period.from, period.to)); return { unitId: u.id, name: u.name, kWh: s?.totals.kWh ?? null, coverage: s?.coverage ?? null }; }));
  // with no AC chosen, the page opens on the one that used the most rather than the first by name (IR815)
  const isChosen = (one("unitIds") ?? "").split(",").some((id) => units.some((u) => u.id === id));
  const topId = isChosen ? null : topUsers(await ranking)[0]?.unitId ?? null;
  const unitIds = topId ? [topId] : pickUnits(units, one("unitIds"));
  const options = baselinesFor(baselines, unitIds);
  const baseline = one("baselineId") === "none" ? undefined : options.find((b) => b.id === one("baselineId")) ?? options[0];
  const name = new Map(own.map((u) => [u.id, u.name]));
  const live: EnergyLive = {
    units: own,
    baselines: options.map((b) => ({ id: b.id, label: baselineLabel(b) })),
    baselineId: baseline?.id ?? null,
    summary: null,
    daily: [],
    compare: null,
    top: [],
    isTopDefault: topId !== null,
    // "none" is carried too, so coming back from Carbon offsets keeps No baseline rather than the default one
    query: selectionQuery({ unitIds, period: kind, from: one("from"), to: one("to"), baselineId: one("baselineId") === "none" ? "none" : baseline?.id }),
    lastMonth: previousMonth(now, display.timeZone),
    unitIds,
    period,
    properties,
    prefs,
  };
  if (unitIds.length > 0 && !period.error) {
    try {
      const days = dayRanges(period.from, period.to, display.locale);
      const [total, perDay, each] = await Promise.all([sum(unitIds, period.from, period.to, baseline?.id), Promise.all(days.map((d) => sum(unitIds, d.from, d.to))), ranking]);
      const minutes = (Date.parse(period.to) - Date.parse(period.from)) / 60_000;
      // a comparable baseline is shown as an even daily share of its value (display only; savings come from the API)
      const base = total.totals.savedKWh === null ? null : total.baselineSnapshot?.baselineKWh ?? null;
      live.summary = summaryView(total, i);
      live.raw = { kWh: total.totals.kWh, baseline: base, tariff: total.tariffVersion, factor: total.factorSnapshot ? i.t("{region} {year} · {factor} kgCO₂e/kWh (demo factor)", { region: total.factorSnapshot.region, year: total.factorSnapshot.year, factor: total.factorSnapshot.kgCO2ePerKWh }) : null, coverage: total.coverage };
      live.top = topUsers(each);
      live.daily = days.map((d, index) => ({ label: d.label, actual: perDay.at(index)?.totals.kWh ?? null, baseline: base === null ? null : (base * (Date.parse(d.to) - Date.parse(d.from))) / 60_000 / minutes }));
      if (unitIds.length > 1) {
        const rows = await Promise.all(unitIds.map(async (u) => {
          const b = baselinesFor(baselines, [u])[0];
          const [s, byDay] = await Promise.all([sum([u], period.from, period.to, b?.id), days.length <= 7 ? Promise.all(days.map((d) => sum([u], d.from, d.to))) : Promise.resolve(null)]);
          return { row: compareRow(u, name.get(u) ?? u.slice(0, 8), s, i.t), byDay: byDay?.map((x) => x.totals.kWh ?? 0) ?? null };
        }));
        const byDays = rows.map((r) => r.byDay); // the daily series only when every unit has one
        live.compare = { rows: rows.map((r) => r.row), series: byDays.every((d): d is number[] => d !== null) ? byDays : null };
      }
    } catch (error) {
      if (!(error instanceof CoreError) || error.error.code !== "VALIDATION") throw error; // an unusable period or unit set shows on the page
      live.error = actionMessage({ code: error.error.code, messageKey: error.error.messageKey, fieldErrors: error.error.fieldErrors, retryAfterSeconds: error.error.retryAfterSeconds }, i.t);
    }
  }
  return <EnergyView live={live} />;
}
