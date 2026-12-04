// Customer alert policies (FR-C15, DD-C15, Figma Client 06e/06f, IR243): the default policy's rules with the
// customer's on / off settings (policies.setDefaultRule, owner only, IR115), the customer's own policies with their
// When / Then sentences and attached ACs, and the editor's form, checks, summary sentence and policies.save input
// (hidden fields: recipients = the session membership, escalation 60, cooldown 5, Preferences.timezone, priority 50 —
// kept on edit, IR120). Pure code shared by the Server Component and the client view; texts in the display language
// (`t` / `i`, IR261).
import { metricUnit, opSymbol, recoveryError, type Channel, type Operator, type Severity } from "@ac/web/lib/adminAlerts";
import { EN, showDate, translator, type I18n, type T, textOf } from "@ac/web/lib/i18n";
import type { OpInput } from "@ac/web/lib/opTypes";
import { metrics } from "@ac/web/lib/devices";
import { oneOfOrThrow } from "@ac/web/lib/oneOf";
import { byNumber } from "@ac/web/lib/order";
import { codePoints, wrapped } from "@ac/web/lib/text";
import { entryOf, lookup } from "@ac/web/lib/lookup";

const AIR_QUALITY = "Air quality";
const TEMPERATURE = "temperature";

const en = translator("en");

export interface PolicyWindow { weekdays: number[]; startLocal: string; endLocal: string }
/** DefaultAlertRule / DefaultRuleSetting / Policy (alert and default_alert kinds) of service-contracts.ts. */
interface ApiRule {
  ruleKey: string; name: string; category: "air_quality" | "fault" | "maintenance" | "connection"; metric: string; operator: Operator; threshold: number;
  recoveryThreshold: number; durationSeconds: number; activeWindow: PolicyWindow | null; severity: Severity;
}
interface ApiRuleSetting { id: string; version: number; ruleKey: string; customerId: string; enabled: boolean; changedByMembershipId: string; reason: string | null; updatedAt: string }
export interface ApiDefaultPolicy { id: string; version: number; kind: "default_alert"; name: string; rules: ApiRule[]; ruleSettings: ApiRuleSetting[] }
export interface ApiAlertPolicy {
  id: string; version: number; kind: "alert"; name: string; unitIds: string[]; timezone: string; enabled: boolean; priority: number; disabledReason: string | null;
  customerId: string; recipientMembershipIds: string[]; channels: Channel[]; escalateAfterMinutes: number; cooldownMinutes: number;
  metric: string; operator: Operator; threshold: number; recoveryThreshold: number; durationSeconds: number; activeWindow: PolicyWindow | null; severity: Severity;
}

const label: Record<string, string> = {
  temperature: "Room temperature", humidity: "Humidity", co2: "CO₂", pm25: "PM2.5", power: "Power", refrigerant_pressure: "Refrigerant pressure",
  compressor_cycles: "Compressor cycles", airflow_drop: "Airflow drop", heartbeat_gap: "Heartbeat gap", vibration: "Vibration",
};
const severityText: Record<Severity, string> = { normal: "Info", warning: "Warning", critical: "Critical" };
const categoryText: Record<ApiRule["category"], string> = { air_quality: AIR_QUALITY, fault: "Fault cause", maintenance: "Maintenance", connection: "Connection" };
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** “60 s”, “15 min”, “3 h”. */
export function durationText(s: number): string {
  if (s >= 3600 && s % 3600 === 0) return `${String(s / 3600)} h`;
  if (s >= 60 && s % 60 === 0) return `${String(s / 60)} min`;
  return `${String(s)} s`;
}
/** The unit after a threshold: " %", " cycles / h", " °C" …, or nothing. */
function unitSuffix(unit: string): string {
  if (unit === "%") return " %";
  if (unit === "cycles/h") return " cycles / h";
  return unit ? ` ${unit}` : "";
}
/** “Room temperature ≥ 30 °C for 60 s”, “No heartbeat for 15 min”. */
export function conditionText(c: { metric: string; operator: Operator; threshold: number; durationSeconds: number }, t: T = en): string {
  if (c.metric === "heartbeat_gap") return t("No heartbeat for {n} min", { n: c.threshold });
  const unit = lookup(metricUnit, c.metric) ?? "";
  const value = `${String(c.threshold)}${unitSuffix(unit)}`;
  return t("{metric} {op} {value} for {duration}", { metric: textOf(label, c.metric, t) ?? c.metric, op: entryOf(opSymbol, c.operator), duration: durationText(c.durationSeconds), value });
}
/** “on weekdays”, “on weekends”, “on Mon, Wed”, or "" for every day. */
const daysText = (weekdays: number[], t: T) => {
  const days = [...weekdays].toSorted(byNumber);
  const key = days.join(",");
  if (days.length === 7) return "";
  if (key === "1,2,3,4,5") return t("on weekdays");
  if (key === "6,7") return t("on weekends");
  return t("on {days}", { days: days.map((d) => t(dayNames[d - 1] ?? String(d))).join(", ") });
};
/** “only 08:00–19:00 on weekdays”, “only 22:00–06:00”, “only 09:00–12:00 on Sat, Sun”. */
export function windowText(w: PolicyWindow, t: T = en): string {
  const d = daysText(w.weekdays, t);
  return `${t("only {from}–{to}", { from: w.startLocal, to: w.endLocal })}${wrapped(d, " ")}`;
}
const recoverText = (op: Operator, v: number, metric: string, t: T) => t(op === "gt" || op === "gte" ? "recover below {value} {unit}" : "recover above {value} {unit}", { value: v, unit: lookup(metricUnit, metric) ?? "" }).trim();
const CHANNEL_TEXT = new Map<Channel, string>([["inApp", "in-app"], ["email", "email"], ["whatsapp", "WhatsApp"]]);
const channelText = (cs: Channel[], t: T) => cs.map((c) => t(CHANNEL_TEXT.get(c) ?? c)).join(" + ");

export interface DefaultRuleRow { ruleKey: string; name: string; condition: string; category: ApiRule["category"]; type: string; severity: Severity; enabled: boolean; version: number }
/** The default policy's rules with this customer's settings (a rule without a setting is on, version 0); the rule names
are HQ's, the rest is in the display language and the day a rule was turned off in the user's display time zone. */
export function defaultRuleRows(p: ApiDefaultPolicy, customerId: string | null, me: string, i: I18n = EN): { rows: DefaultRuleRow[]; on: number; notes: string[] } {
  const { t } = i;
  const mine = new Map(p.ruleSettings.filter((s) => s.customerId === customerId).map((s) => [s.ruleKey, s]));
  const rows = p.rules.map((r) => {
    const s = mine.get(r.ruleKey);
    return { ruleKey: r.ruleKey, name: r.name, condition: conditionText(r, t), category: r.category, type: textOf(categoryText, r.category, t) ?? r.category, severity: r.severity, enabled: s?.enabled ?? true, version: s?.version ?? 0 };
  });
  const turnedOff = rows.filter((r) => !r.enabled).map((r) => ({ r, s: mine.get(r.ruleKey) }));
  const notes = turnedOff.filter((x): x is typeof x & { s: NonNullable<typeof x.s> } => x.s !== undefined).map(({ r, s }) => (
    t("Turned off: “{rule}” — no alerts from this rule on any of your ACs (turned off {by}, {date}). HQ still sees device status.", { rule: r.name, by: t(s.changedByMembershipId === me ? "by you" : "by the account owner"), date: showDate(s.updatedAt, i.display) })
  ));
  return { on: rows.filter((r) => r.enabled).length, rows, notes };
}

export interface PolicyCard {
  id: string; version: number; name: string; badge: string; enabled: boolean; when: string; response: string;
  attached: string[]; attachedText: string; note: string | null;
}
const GROUP_TEXT: Record<string, string> = { co2: AIR_QUALITY, pm25: AIR_QUALITY, temperature: "Temperature", humidity: "Humidity", power: "Power" };
const groupOf = (metric: string, t: T) => textOf(GROUP_TEXT, metric, t) ?? t(metric);
const DISABLED_NOTE: Record<string, string> = { unit_archived: "An attached AC was archived.", capability_changed: "An attached AC's capabilities changed — check the condition." };
function attachedText(names: string[], t: T): string {
  if (names.length === 0) return t("Not attached to any AC yet — attach it from an AC’s page");
  return t(names.length === 1 ? "Attached to {n} AC: {names}" : "Attached to {n} ACs: {names}", { n: names.length, names: names.join(", ") });
}
/** One card per own policy (Figma 06e): When / Then sentences and the attached ACs (attaching happens on each AC). */
export function policyCards(ps: ApiAlertPolicy[], unitName: (id: string) => string | undefined, t: T = en): PolicyCard[] {
  return [...ps].toSorted((a, b) => a.name.localeCompare(b.name)).map((p) => {
    const names = p.unitIds.map((id) => unitName(id) ?? "AC");
    return {
      id: p.id, version: p.version, name: p.name, badge: groupOf(p.metric, t), enabled: p.enabled,
      when: [conditionText(p, t), recoverText(p.operator, p.recoveryThreshold, p.metric, t), p.activeWindow ? windowText(p.activeWindow, t) : null].filter(Boolean).join(" · "),
      response: t("{severity} · notify {channels}", { severity: t(severityText[p.severity]), channels: channelText(p.channels, t) }), attached: names,
      attachedText: attachedText(names, t),
      note: textOf(DISABLED_NOTE, p.disabledReason, t) ?? null,
    };
  });
}

export type MetricGroup = "temperature" | "humidity" | "air" | "power";
export interface PolicyForm {
  name: string; group: MetricGroup; metric: string; operator: Operator; threshold: string; recovery: string; duration: string; unit: "s" | "min";
  windowOn: boolean; weekdays: number[]; start: string; end: string; severity: Severity; email: boolean;
}
export const metricGroups: { id: MetricGroup; label: string; sub: string }[] = [
  { id: TEMPERATURE, label: "Temperature", sub: "°C" }, { id: "humidity", label: "Humidity", sub: "%" }, { id: "air", label: AIR_QUALITY, sub: "CO₂ ppm · PM2.5" }, { id: "power", label: "Power", sub: "kW" },
];
const groupMetric: Record<MetricGroup, string> = { temperature: TEMPERATURE, humidity: "humidity", air: "co2", power: "power" };
const METRIC_GROUP = new Map<string, MetricGroup>([["co2", "air"], ["pm25", "air"], ["humidity", "humidity"], ["power", "power"]]);
const groupOfMetric = (m: string): MetricGroup => METRIC_GROUP.get(m) ?? TEMPERATURE;
export const metricOfGroup = (g: MetricGroup) => entryOf(groupMetric, g);
/** The editor's values: an existing policy's, or a new one (room temperature ≥ 30 °C for 1 min, recovering below 28). */
export function policyForm(p?: ApiAlertPolicy | null): PolicyForm {
  if (!p) return { name: "", group: TEMPERATURE, metric: TEMPERATURE, operator: "gte", threshold: "30", recovery: "28", duration: "1", unit: "min", windowOn: false, weekdays: [1, 2, 3, 4, 5], start: "08:00", end: "19:00", severity: "warning", email: false };
  const isMin = p.durationSeconds % 60 === 0;
  return {
    name: p.name, group: groupOfMetric(p.metric), metric: p.metric, operator: p.operator, threshold: String(p.threshold), recovery: String(p.recoveryThreshold),
    duration: String(isMin ? p.durationSeconds / 60 : p.durationSeconds), unit: isMin ? "min" : "s", windowOn: !!p.activeWindow, weekdays: p.activeWindow?.weekdays ?? [1, 2, 3, 4, 5],
    start: p.activeWindow?.startLocal ?? "08:00", end: p.activeWindow?.endLocal ?? "19:00", severity: p.severity, email: p.channels.includes("email"),
  };
}
const toNumber = (v: string) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const seconds = (f: PolicyForm) => {
  const d = toNumber(f.duration);
  if (d === null) return null;
  return Math.round(f.unit === "min" ? d * 60 : d);
};
/** The editor's checks (DD-C15; the API checks them again): name 1–120, numbers, the recovery direction, 1 s–24 h, a
window with days and different times. */
/** The editor's checked fields, top to bottom, and their element ids: a refused save focuses the first one (IR623). */
export const POLICY_FIELDS = ["name", "threshold", "duration", "recovery", "window"] as const;
export const policyFieldId = (k: (typeof POLICY_FIELDS)[number]) => `policy-${k}`;
export function policyErrors(f: PolicyForm, tr: T = en): Partial<Record<"name" | "threshold" | "recovery" | "duration" | "window", string>> {
  const e: Partial<Record<"name" | "threshold" | "recovery" | "duration" | "window", string>> = {};
  const name = f.name.trim();
  if (!name || codePoints(name) > 120) e.name = tr("Name is 1–120 characters.");
  const t = toNumber(f.threshold), r = toNumber(f.recovery), s = seconds(f);
  if (t === null) e.threshold = tr("Enter a number.");
  if (r === null) e.recovery = tr("Enter a number.");
  if (t !== null && r !== null) { const bad = recoveryError(f.operator, t, r, tr); if (bad) e.recovery = bad; }
  if (s === null || s < 1 || s > 86_400) e.duration = tr("Between 1 s and 24 h.");
  if (f.windowOn && (f.weekdays.length === 0 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.end) || f.start === f.end)) e.window = tr("Pick at least one day and two different times.");
  return e;
}
const VERB: Record<string, string> = { critical: "Alert me (critical)", warning: "Warn me" };
/** The live summary sentence (Figma 06f): “Warn me when CO₂ stays ≥ 1200 ppm for 15 min on weekdays 08:00–19:00. Clears below 1000 ppm.” */
export function summaryText(f: PolicyForm, t: T = en): string {
  const verb = textOf(VERB, f.severity, t) ?? t("Tell me");
  const unit = lookup(metricUnit, f.metric) ?? "";
  const s = seconds(f);
  const d = f.windowOn && f.weekdays.length > 0 ? daysText(f.weekdays, t) : "";
  const daysPart = d ? `${d} ` : "";
  const win = f.windowOn && f.weekdays.length > 0 ? ` ${daysPart}${f.start}–${f.end}` : "";
  const what = f.metric === "co2" || f.metric === "pm25" ? lookup(label, f.metric) ?? f.metric : (textOf(label, f.metric, t) ?? f.metric).toLowerCase();
  const isUp = f.operator === "gt" || f.operator === "gte";
  return t(isUp ? "{verb} when {what} stays {op} {value} {unit} for {duration}{window}. Clears below {recovery} {unit}." : "{verb} when {what} stays {op} {value} {unit} for {duration}{window}. Clears above {recovery} {unit}.",
    { verb, what, unit, op: entryOf(opSymbol, f.operator), value: f.threshold || "…", duration: s === null ? "…" : durationText(s), window: win, recovery: f.recovery || "…" }).replaceAll(/ +/g, " ");
}
/** policies.save input (AlertPolicyInput): the form plus the hidden fields — new: the session membership as recipient,
escalation 60, cooldown 5, the Preferences time zone, priority 50; edit: the policy's own (IR120). */
export function policyInput(f: PolicyForm, existing: ApiAlertPolicy | null, ctx: { customerId: string; membershipId: string; timezone: string }): OpInput<"policies.save"> {
  return {
    ...(existing && { id: existing.id }), kind: "alert" as const, name: f.name.trim(), customerId: ctx.customerId,
    timezone: existing?.timezone ?? ctx.timezone, enabled: existing?.enabled ?? true, priority: existing?.priority ?? 50,
    recipientMembershipIds: existing?.recipientMembershipIds ?? [ctx.membershipId], escalateAfterMinutes: existing?.escalateAfterMinutes ?? 60, cooldownMinutes: existing?.cooldownMinutes ?? 5,
    channels: (f.email ? ["inApp", "email"] : ["inApp"]), metric: oneOfOrThrow(metrics, f.metric, "metric"), operator: f.operator, threshold: Number(f.threshold), recoveryThreshold: Number(f.recovery),
    durationSeconds: seconds(f) ?? 0, activeWindow: f.windowOn ? { weekdays: [...f.weekdays].toSorted(byNumber), startLocal: f.start, endLocal: f.end } : null, severity: f.severity,
  };
}
/** The on / off switch of a policy card: the saved policy with only `enabled` changed. */
export const toggledInput = (p: ApiAlertPolicy, enabled: boolean) => ({ ...policyInput(policyForm(p), p, { customerId: p.customerId, membershipId: "", timezone: p.timezone }), enabled, channels: p.channels });

/** A refused policy write in the client's words. */
export function policyRefusal(f: { code: string; fieldErrors: Record<string, string> }, t: T = en): string {
  if (f.code === "FORBIDDEN") return t("Not saved: only the account owner can switch default rules.");
  if (f.code === "CONFLICT") return t("Not saved: this policy changed meanwhile — the latest version is shown.");
  if (f.code === "NOT_FOUND") return t("Not saved: this policy no longer exists.");
  const fe = f.fieldErrors;
  if (fe.recoveryThreshold) return t("Not saved: the recovery value must be on the safe side of the limit.");
  if (fe.durationSeconds) return t("Not saved: the duration is 1 s to 24 h.");
  if (fe.activeWindow || fe["activeWindow.weekdays"]) return t("Not saved: check the days and times of “Only if”.");
  if (fe.channels) return t("Not saved: choose how to be notified.");
  if (fe.name) return t("Not saved: the name is 1–120 characters.");
  return t("Not saved ({code}).", { code: f.code });
}

/** Where a policy made from an AC's Attach dialog goes back to (UI/UX loop R46): only an AC page of this app, with the
new policy to tick there; null for any other address. */
export function unitBackHref(returnTo: string | null, policyId?: string): string | null {
  if (!returnTo || !/^\/customer\/units\/[\w-]+$/.test(returnTo)) return null;
  return policyId ? `${returnTo}?attach=${encodeURIComponent(policyId)}` : returnTo;
}
