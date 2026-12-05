// HQ contractor register (FR-A21, DD-A21, IR131, IR133, Figma Admin 06-9 699:20918) from the Core API: one row per
// contractor organization (with or without a profile), the 90-day KPI tiles, the profile facts, the rate card in
// effect and the scheduled ones, the technicians with their certificates, and the profile / rate card forms. Pure code
// shared by the server loader and the client view; Vitest covers it. Texts in the display language (`i` / `t`, IR291);
// the register's dates — delegation, insurance, rate card starts, memberships and certificates — are Kuala Lumpur days,
// as on the contractor's own certifications (IR277).
import { businessDay, KL } from "@ac/web/lib/clientBilling";
import { EN, showDayMonth, translator, type I18n, type T, textOf } from "@ac/web/lib/i18n";
import { actionMessage } from "@ac/web/lib/actionMessage";
import { amount } from "@ac/web/lib/money";
import { qualificationLabel } from "@ac/web/lib/partnerJobDetail";
import type { IconName } from "@ac/web/components/Icon";
import { byText } from "@ac/web/lib/order";
import { codePoints, isEmail, utf8Length } from "@ac/web/lib/text";

const en = translator("en");

export interface ApiKpis { period: { from: string; to: string }; offerAcceptance: number | null; arrivalInWindow: number | null; firstTimeAccepted: number | null; averageRating: number | null; ratingCount: number; reworkRate: number | null }
export interface ApiProfile {
  id: string; version: number; organizationId: string; name: string; status: "active" | "suspended"; registrationNo: string; serviceAreas: string[]; contactEmail: string;
  insuranceValidUntil: string | null; delegation: { from: string; to: string }; rateCardId: string | null; suspendedReason: string | null; kpis: ApiKpis; createdAt: string; updatedAt: string;
}
export type WorkType = "periodic_inspection" | "repair_base" | "emergency" | "rework_deduction";
export interface ApiRateCard { id: string; version: number; contractorOrgId: string; effectiveFrom: string; currency: "MYR" | "USD"; lines: { workType: WorkType; amountMinor: number; note: string | null }[] }
export interface ApiCertificate {
  id: string; version: number; membershipId: string; organizationId: string; code: string; name: string; number: string; issuedAt: string; expiresAt: string; fileName: string | null;
  status: "valid" | "expiring" | "expired" | "pending_verification" | "rejected"; renewalOf: string | null; createdAt: string;
  verifiedAt?: string | null; trainingRequestedAt?: string | null;
}
export interface ApiTechnician { id: string; displayName: string; organizationId: string; role: string; validUntil: string | null; qualifications: { code: string; validFrom: string; validUntil: string; revokedAt: string | null }[] }
type Tone = "ok" | "warn" | "crit" | "primary" | "muted";

const pct = (v: number | null) => (v === null ? "—" : `${String(Math.round(v))} %`);
/** A register date in the user's language: “15 Oct”, the Kuala Lumpur day of a certificate or membership end. */
const dayMonth = (iso: string, i: I18n) => showDayMonth(iso, { locale: i.display.locale, timeZone: KL });

/** One contractor organization of the list (Figma “contractor-a · KL, Selangor · 2 technicians · Active”). */
export interface ContractorRow { id: string; name: string; sub: string; badge: { label: string; tone: Tone } }
export function contractorRows(orgs: { id: string; name: string }[], profiles: ApiProfile[], technicians: ApiTechnician[], t: T = en): ContractorRow[] {
  return [...orgs].toSorted((a, b) => a.name.localeCompare(b.name)).map((o) => {
    const p = profiles.find((x) => x.organizationId === o.id);
    const n = technicians.filter((x) => x.organizationId === o.id).length;
    const techs = t(n === 1 ? "1 technician" : "{n} technicians", { n });
    if (!p) return { id: o.id, name: o.name, sub: t("no contractor profile yet · {techs}", { techs }), badge: { label: t("No profile"), tone: "muted" } };
    return {
      id: o.id, name: p.name, sub: `${p.serviceAreas.join(", ")} · ${p.status === "suspended" ? t("offers suspended") : techs}`,
      badge: p.status === "active" ? { label: t("Active"), tone: "ok" } : { label: t("Suspended"), tone: "crit" },
    };
  });
}

/** The 90-day KPI tiles (IR131 item 6); SLA targets are per plan type (SLA tab), so the tiles name the measure. */
export function kpiTiles(k: ApiKpis, t: T = en): { label: string; value: string; icon?: IconName; sub: string; tone?: "warn" | "crit" }[] {
  return [
    { label: t("Offer acceptance"), value: pct(k.offerAcceptance), sub: t(k.offerAcceptance === null ? "no answered offers · 90 d" : "of answered or expired offers · 90 d") },
    { label: t("Arrival in window"), value: pct(k.arrivalInWindow), sub: t(k.arrivalInWindow === null ? "no check-ins · 90 d" : "check-ins inside the scheduled slot") },
    { label: t("Report accepted first time"), value: pct(k.firstTimeAccepted), sub: t(k.firstTimeAccepted === null ? "no reviewed reports · 90 d" : "first submitted version accepted") },
    { label: t("Customer rating"), value: k.averageRating === null ? "—" : k.averageRating.toFixed(1), icon: k.averageRating === null ? undefined : "star", sub: t(k.ratingCount === 1 ? "1 rating (Client)" : "{n} ratings (Client)", { n: k.ratingCount }) },
    { label: t("Rework rate"), value: pct(k.reworkRate), sub: t(k.reworkRate === null ? "no completed jobs · 90 d" : "completed jobs with a rework follow-up"), tone: k.reworkRate !== null && k.reworkRate > 10 ? "warn" : undefined },
  ];
}

/** The profile facts (Figma: Registration, Service areas, Delegation period, Contact, Insurance). */
export function profileFacts(p: ApiProfile, now: number, i: I18n = EN): [string, string][] {
  const { t } = i;
  const day = (iso: string) => businessDay(iso, i.display.locale);
  const ins = p.insuranceValidUntil;
  const insurance = (until: string) => (Date.parse(until) <= now ? t("expired {date}", { date: day(until) }) : t("valid to {date}", { date: day(until) }));
  return [
    [t("Registration"), p.registrationNo], [t("Service areas"), p.serviceAreas.join(", ")], [t("Delegation period"), `${day(p.delegation.from)} – ${day(p.delegation.to)}`],
    [t("Contact"), p.contactEmail], [t("Insurance"), ins ? insurance(ins) : t("not recorded — the delegation runs a year")],
  ];
}

export const WORK_TYPES: { id: WorkType; label: string }[] = [
  { id: "periodic_inspection", label: "Periodic inspection (per unit)" }, { id: "repair_base", label: "Repair — base visit" },
  { id: "emergency", label: "Emergency call-out (< 4 h)" }, { id: "rework_deduction", label: "Rework deduction (2nd return)" },
];
/** “450.00”, a rework deduction as “− 120.00” (thousands separated, as every amount). */
export const rateAmount = (l: { workType: WorkType; amountMinor: number }) => `${l.workType === "rework_deduction" && l.amountMinor > 0 ? "− " : ""}${amount(l.amountMinor)}`;

/** The rate card in effect (rateCardId) and the versions scheduled after it. Lines keep their work type (`workType`)
beside the label, so the rate card form finds them in any language. */
export function rateCardView(cards: ApiRateCard[], rateCardId: string | null, now: number, i: I18n = EN) {
  const { t } = i;
  const day = (iso: string) => businessDay(iso, i.display.locale);
  const current = cards.find((c) => c.id === rateCardId) ?? null;
  const lines = (c: ApiRateCard) => WORK_TYPES.flatMap((w) => c.lines.filter((l) => l.workType === w.id).map((l) => ({ workType: w.id, label: t(w.label), amount: rateAmount(l), entry: (l.amountMinor / 100).toFixed(2), note: l.note })));
  return {
    current: current ? { title: t("Rate card v{v} (from {date})", { v: current.version, date: day(current.effectiveFrom) }), since: t("v{v} (from {date})", { v: current.version, date: day(current.effectiveFrom) }), currency: current.currency, lines: lines(current) } : null,
    scheduled: cards.filter((c) => Date.parse(c.effectiveFrom) > now).toSorted((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)).map((c) => ({ id: c.id, title: t("v{v} from {date} · scheduled", { v: c.version, date: day(c.effectiveFrom) }), currency: c.currency, lines: lines(c) })),
    nextVersion: Math.max(0, ...cards.map((c) => c.version)) + 1,
  };
}

/** Whether HQ verified a later certificate in its place: its renewal, or one of the same qualification (as the API's expiry reminders, IR336). */
function isReplaced(c: ApiCertificate, certs: ApiCertificate[]): boolean {
  const isVerified = (n: ApiCertificate) => n.status === "valid" || n.status === "expiring";
  const isSame = (n: ApiCertificate) => n.renewalOf === c.id || (n.code === c.code && c.code !== "other");
  return certs.some((n) => isVerified(n) && isSame(n) && Date.parse(n.expiresAt) > Date.parse(c.expiresAt));
}

/** One technician of the contractor with the qualifications and the certificate state (Figma “1 expiring · 10-15”). */
export interface TechRow { id: string; name: string; sub: string; badge: { label: string; tone: Tone } }
export function technicianRows(technicians: ApiTechnician[], certs: ApiCertificate[], now: number, i: I18n = EN): TechRow[] {
  const { t } = i;
  return technicians.map((x) => {
    const until = x.validUntil;
    const ended = !!until && Date.parse(until) <= now;
    const quals = x.qualifications.filter((q) => !q.revokedAt);
    const inForce = quals.filter((q) => Date.parse(q.validUntil) > now);
    const named = inForce.length > 0 ? inForce : quals;
    const sub = ended ? t("membership ended {date}", { date: dayMonth(until, i) }) : named.map((q) => qualificationLabel(q.code, t).replace(/ (unit )?work$/, "")).join(" · ") || t("no qualifications");
    const mine = certs.filter((c) => c.membershipId === x.id);
    const pending = mine.filter((c) => c.status === "pending_verification").length;
    const expiring = mine.filter((c) => c.status === "expiring" && !isReplaced(c, mine));
    const soonest = inForce.toSorted((a, b) => Date.parse(a.validUntil) - Date.parse(b.validUntil))[0];
    let badge: TechRow["badge"];
    if (ended) badge = { label: t("Expired"), tone: "muted" };
    else if (pending) badge = { label: t("{n} awaiting verification", { n: pending }), tone: "primary" };
    else if (expiring.length > 0) badge = { label: t("{n} expiring · {date}", { n: expiring.length, date: dayMonth(expiring.map((c) => c.expiresAt).toSorted(byText)[0] ?? "", i) }), tone: "warn" };
    else if (!soonest || quals.length === 0) badge = { label: t(quals.length > 0 ? "Expired" : "None"), tone: quals.length > 0 ? "crit" : "muted" };
    else if (Date.parse(soonest.validUntil) - now <= 30 * 86_400_000) badge = { label: t("expiring · {date}", { date: dayMonth(soonest.validUntil, i) }), tone: "warn" };
    else badge = { label: t("Valid"), tone: "ok" };
    return { id: x.id, name: x.displayName, sub, badge, ended };
  })
    // the technicians who can work first, ended memberships below them in the same order (one active among fifteen ended, UI/UX loop R121)
    .toSorted((a, b) => Number(a.ended) - Number(b.ended))
    .map((r) => ({ id: r.id, name: r.name, sub: r.sub, badge: r.badge }));
}

/** The certificates waiting for HQ (Verify uploads), oldest first. */
export const pendingCertificates = (certs: ApiCertificate[]) => certs.filter((c) => c.status === "pending_verification").toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

/** The profile form (IR131 item 1): registration 1–64, 1–20 distinct service areas of 1–80, a contact e-mail. */
export function profileErrors(f: { registrationNo: string; serviceAreas: string; contactEmail: string }, t: T = en): Record<string, string> {
  const e: Record<string, string> = {};
  const r = codePoints(f.registrationNo.trim());
  if (r < 1 || r > 64) e.registrationNo = t("1–64 characters.");
  const areas = areasOf(f.serviceAreas);
  if (areas.length === 0 || areas.length > 20 || areas.some((a) => codePoints(a) > 80) || new Set(areas.map((a) => a.toLowerCase())).size !== areas.length) e.serviceAreas = t("1–20 different areas, comma-separated.");
  if (!isEmail(f.contactEmail.trim()) || utf8Length(f.contactEmail.trim()) > 254) e.contactEmail = t("A valid e-mail address.");
  return e;
}
export const areasOf = (v: string) => v.split(",").map((a) => a.trim()).filter(Boolean);

/** The rate card form (IR131 item 3): effective from a future time, 1–4 lines of different work types, amounts ≥ 0. */
export function rateCardErrors(f: { effectiveFrom: string | null; lines: { workType: string; amount: string; note: string }[] }, now: number, t: T = en): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.effectiveFrom || Date.parse(f.effectiveFrom) <= now) e.effectiveFrom = t("Effective from a future date.");
  const lines = rateLinesError(f.lines, t);
  if (lines) e.lines = lines;
  return e;
}
/** What is wrong with the lines of a rate card, or undefined. */
function rateLinesError(lines: { workType: string; amount: string; note: string }[], t: T): string | undefined {
  if (lines.length === 0 || lines.length > 4) return t("1–4 lines.");
  if (new Set(lines.map((l) => l.workType)).size !== lines.length) return t("Each work type once.");
  if (lines.some((l) => !/^\d+(\.\d{1,2})?$/.test(l.amount.trim()))) return t("Amounts are non-negative with at most two decimals.");
  return lines.some((l) => codePoints(l.note.trim()) > 200) ? t("Notes up to 200 characters.") : undefined;
}
/** The first day of next month in Kuala Lumpur (00:00), the default start of a new rate card. */
export function nextMonthStart(now: number): string {
  const kl = new Date(now + 8 * 3_600_000);
  return new Date(Date.UTC(kl.getUTCFullYear(), kl.getUTCMonth() + 1, 1) - 8 * 3_600_000).toISOString();
}

/** Readable refusals of the contractor register writes. */
export function contractorRefusal(f: { code: string; messageKey: string; fieldErrors: Record<string, string>; retryAfterSeconds?: number | null }, t: T = en): string {
  const keys: Record<string, string> = {
    "errors.profile_exists": "this organization already has a contractor profile",
    "error.duplicateName": "a contractor company with this name exists already", // a new company's name (IR465)
    "error.notContractor": "the organization is not a contractor", "error.organizationFixed": "a profile’s organization cannot change",
    "error.invalidState": "nothing to change in the current state", "error.versionConflict": "the record changed meanwhile — the latest version is shown",
    "error.duplicate": "a rate card already starts then", "error.count": "wrong number of entries", "error.invalid": "not a valid value", "error.length": "too long", "error.required": "required", "error.past": "must be in the future",
  };
  const word = (k: string) => (textOf(keys, k, t) ?? k);
  const fields = Object.entries(f.fieldErrors).map(([k, v]) => `${k}: ${word(v)}`);
  if (fields.length > 0) return fields.join(" · ");
  const known = textOf(keys, f.messageKey, t);
  if (known) return f.code === "CONFLICT" ? t("Not saved: {reason}.", { reason: known }) : `${known}.`;
  if (f.code === "NOT_FOUND") return t("The contractor or the certificate no longer exists.");
  return actionMessage({ ...f, fieldErrors: {} }, t); // the write limit's wait and other codes (IR380)
}
