// The monitoring data as the text a language model reads (IR1064). A model reads well and calculates badly, so every
// average, difference and percentage it may want is worked out here, and unknownFigures() finds the figures of its answer
// that are in none of this text. No customer name, address or user is in the text: the model needs none of them. Pure code.
import type { AdminSummary } from "@ac/web/lib/adminSummary";
import type { ApiAdminAlert } from "@ac/web/lib/adminAlerts";
import { airNumber } from "@ac/web/lib/air";
import type { OverviewUnit } from "@ac/web/lib/customerOverview";
import { zonedParts } from "@ac/web/lib/i18n";
import { metricName } from "@ac/web/lib/metricLabels";
import { entryOf, lookup } from "@ac/web/lib/lookup";
import type { ApiUnitDetail } from "@ac/web/lib/units";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RECENT = 24; // hours explained one by one
const EARLIER_DAYS = 7; // days before them, to compare with
const MAX_ALERTS = 15;
const NONE = "none";
const NOT_CALCULABLE = "not calculable";

export interface Bucket { start: string; value: number | null; count: number }
export interface Series { metric: string; unit: string; buckets: Bucket[] }

/** The period telemetry.series is read for: the last 24 hours and the 7 days before them, in whole minutes. */
export function unitPeriod(now: Date): { from: string; to: string } {
  const to = Math.floor(now.getTime() / 60_000) * 60_000;
  return { from: new Date(to - DAY * (EARLIER_DAYS + 1)).toISOString(), to: new Date(to).toISOString() };
}

/** The same length moved back by whole days: today until 9:00 is compared with yesterday until 9:00, not its evening. */
export function periodBefore(from: string, to: string): { from: string; to: string } {
  const shift = Math.ceil((Date.parse(to) - Date.parse(from)) / DAY) * DAY;
  return { from: new Date(Date.parse(from) - shift).toISOString(), to: new Date(Date.parse(to) - shift).toISOString() };
}

const DIGITS = new Map([["power", 2]]);
const figure = (metric: string, v: number) => { const digits = DIGITS.get(metric); return digits === undefined ? airNumber(metric, v) : v.toFixed(digits); };
const metricTitle = (metric: string) => lookup(metricName, metric) ?? metric;
const signed = (text: string) => (text.startsWith("-") ? text : `+${text}`);
const stamp = (iso: string, timeZone: string) => { const p = zonedParts(iso, timeZone); return `${p.date} ${p.time}`; };
const percent = (now: number, before: number) => (before === 0 ? NOT_CALCULABLE : signed(`${((now - before) / before * 100).toFixed(0)}%`));
/** A name a customer may have typed, as one quoted, short line: data for the model, never a part of its instructions. */
const quoted = (name: string) => JSON.stringify(name.slice(0, 80));

/** The average of the hours by their readings, so that an hour with three readings does not weigh as much as a full one. */
function average(buckets: Bucket[]): number | null {
  let sum = 0, count = 0;
  for (const b of buckets) if (b.value !== null) { sum += b.value * b.count; count += b.count; }
  return count === 0 ? null : sum / count;
}

function seriesLines(s: Series): string[] {
  const show = (v: number | null) => (v === null ? "no data" : figure(s.metric, v));
  const recent = s.buckets.slice(-RECENT), earlier = s.buckets.slice(0, -RECENT);
  const values = recent.map((b) => b.value).filter((v) => v !== null);
  const now = average(recent), before = average(earlier);
  const days = Array.from({ length: Math.ceil(earlier.length / RECENT) }, (_, i) => average(earlier.slice(i * RECENT, (i + 1) * RECENT)));
  const difference = () => {
    if (now === null || before === null) return NOT_CALCULABLE;
    const change = `${signed(figure(s.metric, now - before))} ${s.unit}`;
    return s.metric === "power" ? `${change} (${percent(now, before)})` : change;
  };
  return [
    `- ${metricTitle(s.metric)} (${s.unit}):`,
    `  last 24 hours: average ${show(now)}, lowest hour ${show(values.length > 0 ? Math.min(...values) : null)}, highest hour ${show(values.length > 0 ? Math.max(...values) : null)}, hours without data ${String(recent.length - values.length)} of ${String(recent.length)}`,
    `  the 7 days before: average ${show(before)}, day by day ${days.map((v) => show(v)).join(", ")}`,
    `  difference: ${difference()}`,
  ];
}

const ALERT_KIND: Record<string, string> = {
  sensor: "a reading passed its limit", quality: "data quality", maintenance: "maintenance due", tamper: "device tampering",
  reconciliation_required: "a restriction needs checking", restriction_bypass: "a restriction may have been bypassed",
};
/** The causes the alert screens name (alerts.ts): suspected, never proved (BIZ-17). */
const ALERT_CAUSE: Record<string, string> = { window_open: "an open window", insulation_loss: "poor insulation" };
const SEVERITY = { critical: "critical", warning: "warning", normal: "information" } as const;

export type ExplainAlert = Pick<ApiAdminAlert, "unitId" | "type" | "severity" | "causeCode" | "evidenceText" | "detectedAt">;

/** The alerts a customer's explanation speaks of (IR1065). A suspicion about the device or a usage restriction is HQ's to
take up with the customer, not a model's: those are only counted, and the customer's Alerts page has them. */
const HQ_MATTERS = new Set(["tamper", "reconciliation_required", "restriction_bypass"]);
export const customerAlerts = (alerts: ExplainAlert[]) => alerts.filter((a) => !HQ_MATTERS.has(a.type));
const otherAlerts = (n: number) => (n === 0 ? [] : [`Other open alerts that are not described here: ${String(n)}. The customer sees them in this app`]);

function alertLines(alerts: ExplainAlert[] | null, timeZone: string, unitName?: (id: string) => string | undefined): string[] {
  if (alerts === null) return ["Open alerts: not visible to this user"];
  if (alerts.length === 0) return ["Open alerts: none"];
  return [`Open alerts (${String(alerts.length)}${alerts.length > MAX_ALERTS ? `, the first ${String(MAX_ALERTS)} listed` : ""}):`,
    ...alerts.slice(0, MAX_ALERTS).map((a) => {
      const name = unitName?.(a.unitId), cause = lookup(ALERT_CAUSE, a.causeCode);
      return `- ${entryOf(SEVERITY, a.severity)}, ${lookup(ALERT_KIND, a.type) ?? "other"}${cause === undefined ? "" : `, suspected cause: ${cause}`}, since ${stamp(a.detectedAt, timeZone)}${name === undefined ? "" : `, unit ${quoted(name)}`}: ${quoted(a.evidenceText)}`;
    })];
}

type Unit = Pick<ApiUnitDetail, "displayName" | "connection" | "effectivePowerState" | "observedState" | "lastSeenAt" | "effectiveControlPolicy">;

/** A usage restriction in force: without it the model takes its effect for a fault. */
function limitLines(p: ApiUnitDetail["effectiveControlPolicy"]): string[] {
  if (p.state === "unrestricted") return [];
  return [`Usage limit in force: ${p.policy.kind === "power_off" ? "the air conditioner is kept off" : `cooling cannot be set below ${String(p.policy.minimumCoolingSetpoint)} °C`}`];
}

/** One unit: its state, its settings, each metric's last 24 hours beside the 7 days before, and its open alerts. */
export function unitText(x: { unit: Unit; series: Series[]; alerts: ExplainAlert[] | null; others?: number; now: string; timeZone: string }): string {
  const u = x.unit, o = u.observedState;
  const set = [
    ...(o.power === null ? [] : [`power ${o.power ? "on" : "off"}`]), ...(o.mode ? [`mode ${o.mode}`] : []),
    ...(o.celsius === null ? [] : [`temperature ${String(o.celsius)} °C`]), ...(o.fanLevel ? [`fan ${o.fanLevel}`] : []),
  ];
  const measured = x.series.filter((s) => s.buckets.some((b) => b.value !== null));
  const missing = ["temperature", "humidity", "power"].filter((m) => measured.every((s) => s.metric !== m)).map((m) => metricTitle(m));
  // every series is read for the same period, so the hours of the first are those of all
  const recent = measured.map((s) => new Map(s.buckets.slice(-RECENT).map((b) => [b.start, b.value])));
  const hours = [...(recent[0]?.keys() ?? [])];
  const row = (start: string) => [stamp(start, x.timeZone), ...measured.map((s, i) => { const v = recent.at(i)?.get(start) ?? null; return v === null ? "" : figure(s.metric, v); })];
  const temperature = x.series.find((s) => s.metric === "temperature");
  const room = temperature ? average(temperature.buckets.slice(-RECENT)) : null;
  // an older report says little of what the unit was set to in these hours
  const isRecent = o.observedAt !== null && Date.parse(x.now) - Date.parse(o.observedAt) <= DAY;
  const gap = room === null || o.celsius === null || o.power !== true || !isRecent ? null : room - o.celsius;
  return [
    `Air conditioner ${quoted(u.displayName)}, at ${stamp(x.now, x.timeZone)} (${quoted(x.timeZone)})`,
    `Connection of its IoT device: ${u.connection}${u.lastSeenAt ? `, its last signal ${stamp(u.lastSeenAt, x.timeZone)}` : ""}`,
    `Power state: ${u.effectivePowerState}`,
    `Settings last reported: ${set.join(", ") || "unknown"}${o.observedAt ? ` (reported ${stamp(o.observedAt, x.timeZone)})` : ""}`,
    ...limitLines(u.effectiveControlPolicy),
    ...alertLines(x.alerts, x.timeZone), ...otherAlerts(x.others ?? 0),
    "", "Readings:", ...measured.flatMap((s) => seriesLines(s)),
    ...(measured.length === 0 ? ["- no readings in the last 8 days"] : []),
    ...(gap === null ? [] : [`Average room temperature of the last 24 hours against the set temperature: ${signed(gap.toFixed(1))} °C`]),
    `Not measured on this unit: ${missing.join(", ") || NONE}`,
    ...(measured.length === 0 ? [] : [
      "", "Hour by hour, the last 24 hours (average of each hour; empty = no data):",
      ["hour from", ...measured.map((s) => `${metricTitle(s.metric)} ${s.unit}`)].join(" | "),
      ...hours.map((start) => row(start).join(" | ")),
    ]),
  ].join("\n");
}

interface Energy { kWh: number | null; coverage: number | null }
const energyOf = (s: AdminSummary): Energy => ({ kWh: s.energySummary?.totals.kWh ?? null, coverage: s.energySummary?.coverage ?? null });

/** Which way a different share of valid readings moves the figure: alone, the model explained a rise with fewer readings. */
function shareEffect(now: Energy, before: Energy): string {
  if (now.kWh === null || before.kWh === null || now.coverage === null || before.coverage === null
    || now.kWh === before.kWh || Math.abs(now.coverage - before.coverage) < 0.01) return "";
  const isRise = now.kWh > before.kWh, change = isRise ? "rise" : "fall";
  return isRise === (now.coverage < before.coverage) ? `, so the real ${change} may be larger than shown` : `, so a part of the ${change} may come from the different share`;
}

function energyLines(now: Energy, before: Energy): string[] {
  if (now.kWh === null) return ["Energy used in the period: no data"];
  const share = (e: Energy) => (e.coverage === null ? "unknown" : `${(e.coverage * 100).toFixed(0)}%`);
  const change = before.kWh === null ? "the period before has no data" : `the period before ${before.kWh.toFixed(1)} kWh, difference ${signed((now.kWh - before.kWh).toFixed(1))} kWh (${percent(now.kWh, before.kWh)})`;
  return [
    `Energy used in the period: ${now.kWh.toFixed(1)} kWh; ${change}`,
    `Share of the time with valid power readings: ${share(now)} in the period, ${share(before)} in the period before. Energy without valid readings is not counted${shareEffect(now, before)}`,
  ];
}

const jobsIn = (s: AdminSummary) => String(Object.values(s.jobCounts).reduce((a, b) => a + b, 0));
const done = new Set(["completed", "cancelled"]);

/** The Overview: the state of the units now, the period's energy and jobs beside the period before, and the open alerts. */
export function overviewText(x: {
  summary: AdminSummary; before: AdminSummary; period: { from: string; to: string }; alerts: ExplainAlert[] | null;
  unitNames: Map<string, string>; waiting: number | null; isWholeFleet: boolean; timeZone: string;
}): string {
  const s = x.summary, tz = x.timeZone;
  const saved = s.energyForecast?.forecastSavedKWh ?? null, rate = s.energyForecast?.forecastSavingPercentage ?? null;
  const earlier = periodBefore(x.period.from, x.period.to);
  const jobs = Object.entries(s.jobCounts).filter(([, n]) => n > 0);
  const billing = () => {
    if (s.billingVisibility === "forbidden") return "Overdue invoices: not visible to this user";
    const amounts = (s.amountsByCurrency ?? []).map((m) => `${(m.amountMinor / 100).toFixed(2)} ${m.currency}`).join(", ");
    return `Overdue invoices: ${String(s.overdueInvoiceCount ?? 0)}${amounts ? ` (unpaid ${amounts})` : ""}`;
  };
  return [
    `Air conditioners of ${x.isWholeFleet ? "all customers" : "the chosen customer or property"} (time zone ${quoted(tz)})`,
    `Period: ${stamp(x.period.from, tz)} to ${stamp(x.period.to, tz)}; the period before: ${stamp(earlier.from, tz)} to ${stamp(earlier.to, tz)}`,
    "", "Now:",
    `Units: ${String(s.total)}; running ${String(s.powerOn)}, switched off ${String(s.powerOff)}, not known whether running or off ${String(s.powerUnknown)} (these can still have readings)`,
    `Connection: online ${String(s.online)}, offline ${String(s.offline)}, unknown ${String(s.unknown)}`,
    `Operating rate (running out of the units known to be running or off): ${s.operatingRate === null ? NOT_CALCULABLE : `${s.operatingRate.toFixed(0)}%`}`,
    `Customers: ${String(s.customerCount)}`,
    ...(x.waiting === null ? [] : [`Maintenance requests waiting for the operator: ${String(x.waiting)}`]),
    billing(),
    ...alertLines(x.alerts, tz, (id) => x.unitNames.get(id)),
    "", "In the period:", ...energyLines(energyOf(s), energyOf(x.before)),
    `Maintenance jobs of the period, all states: ${jobsIn(s)}; of the period before, all states: ${jobsIn(x.before)}`,
    `Of the ${jobsIn(s)} jobs of the period: ${jobs.map(([status, n]) => `${status.replaceAll("_", " ")} ${String(n)}`).join(", ") || NONE}; not finished ${String(jobs.reduce((a, [status, n]) => a + (done.has(status) ? 0 : n), 0))}`,
    ...(saved === null || rate === null ? [] : [`Energy-saving forecast against an assumed baseline (an estimate, not measured): ${saved.toFixed(1)} kWh, ${rate.toFixed(0)}%`]),
  ].join("\n");
}

const MAX_UNITS = 20;
const POWER_STATE = { on: "running", off: "switched off", unknown: "not known whether running or off" } as const;

/** One unit of a home page: its state and its readings that are valid now. */
function unitLine(u: OverviewUnit, timeZone: string): string {
  const valid: string[] = [];
  for (const m of u.latestMeasurements) if (m.quality === "valid" && m.value !== null) valid.push(`${metricTitle(m.metric)} ${figure(m.metric, m.value)} ${m.unit}`);
  const seen = u.lastSeenAt === null ? "" : `, its last signal ${stamp(u.lastSeenAt, timeZone)}`;
  return `- ${quoted(u.displayName)}: ${entryOf(POWER_STATE, u.effectivePowerState)}, device ${u.connection}${seen}; readings now: ${valid.join(", ") || NONE}`;
}

/** A customer's home page (IR1065): their units now, the energy of the page's period beside the one before, and the open
alerts. No bill, contract or job: those pages say them exactly. */
export function homeText(x: {
  units: OverviewUnit[]; isEveryUnit: boolean; period: { from: string; to: string }; earlier: { from: string; to: string };
  energy: Energy; before: Energy; alerts: ExplainAlert[]; others: number; now: string; timeZone: string;
}): string {
  const tz = x.timeZone, names = new Map(x.units.map((u) => [u.id, u.displayName]));
  return [
    `${x.isEveryUnit ? "All air conditioners of the customer" : "The air conditioners the customer has chosen"}: ${String(x.units.length)}, at ${stamp(x.now, tz)} (${quoted(tz)})`,
    ...x.units.slice(0, MAX_UNITS).map((u) => unitLine(u, tz)),
    ...(x.units.length > MAX_UNITS ? [`- and ${String(x.units.length - MAX_UNITS)} more that are not listed here`] : []),
    ...alertLines(x.alerts, tz, (id) => names.get(id)), ...otherAlerts(x.others),
    "", `Period: ${stamp(x.period.from, tz)} to ${stamp(x.period.to, tz)}; the period before: ${stamp(x.earlier.from, tz)} to ${stamp(x.earlier.to, tz)}`,
    ...energyLines(x.energy, x.before),
  ].join("\n");
}

const FIGURE = /\d+(?:[.,]\d+)*/g;
const GROUPED = /^\d{1,3}(?:[.,]\d{3})+$/;
/** The values a written figure may stand for: "1,333" is 1333 or, with a decimal comma (Indonesian), 1.333; "2.8" is
never 28. */
const readings = (text: string): { value: number; digits: number }[] => {
  const at = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  const whole = { value: Number(text.replaceAll(/[.,]/g, "")), digits: 0 };
  if (at === -1) return [whole];
  return [...(GROUPED.test(text) ? [whole] : []), { value: Number(`${text.slice(0, at).replaceAll(/[.,]/g, "")}.${text.slice(at + 1)}`), digits: text.length - at - 1 }];
};

/** The figures of an answer that are not in the data it was written from, rounded or not: the model made them up or worked
them out itself. Whole numbers up to 10 pass: they count things ("the 2 units above"). */
export function unknownFigures(answer: string, data: string): string[] {
  const known = [...data.matchAll(FIGURE)].flatMap(([text]) => readings(text).map((r) => r.value));
  const isKnown = (text: string) => readings(text).some(({ value, digits }) => (digits === 0 && value <= 10) || known.some((k) => Math.abs(k - value) <= 0.5 * 10 ** -digits + 1e-9));
  const isTime = (text: string) => /^\d{2}\.\d{2}$/.test(text) && data.includes(` ${text.replace(".", ":")}`); // Indonesian writes 08:58 as 08.58
  return [...new Set([...answer.matchAll(FIGURE)].map(([text]) => text))].filter((text) => !isKnown(text) && !isTime(text));
}
