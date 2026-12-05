// The contractor overview (FR-P01, DD-P01, Figma Contractor 01-1…01-4) from the Core API: the period, the KPI tiles,
// the weekly progress by status, the jobs that need the company's action, today's timeline and the week's team
// capacity, and the recent job activity. Pure code shared by the server loader and the client view; Vitest covers it.
// Texts in the display language (`t` / `i`, IR270). The periods and today's timeline are Kuala Lumpur days and hours;
// deadlines, starts and the activity are instants in the user's display time zone (IR44).
import { klTime } from "@ac/web/lib/devices";
import { businessDay } from "@ac/web/lib/billing";
import { EN, intlTag, relativeTime, showTime, translator, type I18n, type Locale, type T, textOf } from "@ac/web/lib/i18n";
import { wrapped } from "@ac/web/lib/text";
import { isAfter } from "@ac/web/lib/order";
import { entryOf } from "@ac/web/lib/lookup";

const UNASSIGNED = "unassigned";
const IN_PROGRESS = "in_progress";
const TECHNICIAN = "technician";

const en = translator("en");

export interface Slot { startAt: string; endAt: string }

/** The earliest of an offer's candidate times (IR636): the one place that needs a single time, such as a list column. */
export const firstSlot = (slots: readonly Slot[]): Slot | null => slots.toSorted((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)).at(0) ?? null;

/** jobs.list rows of a contractor (IR23): the offer before the access window, the summary inside it, the history after. */
export type ApiPartnerJob =
  | { projection: "offer"; status: "offered" | "accepted"; jobId: string; jobVersion: number; offerId: string; type: string; siteAddress: string | null; requestedSlot: Slot; dueAt: string; offerExpiresAt: string; candidateSlots: Slot[]; accessValidFrom?: string; accessValidUntil?: string; origin?: string; partnerSlotProposal?: { status: string } | null }
  | { projection: "summary"; id: string; version: number; unitId: string; type: string; status: string; dueAt: string; requestedSlot: Slot; scheduledSlot: Slot | null; assignmentId: string | null; displayStatus: string; technicianMembershipId: string | null; assignmentAcknowledgement?: "pending" | "accepted" | "cant_make" | null; accessValidFrom?: string | null; accessValidUntil?: string | null; origin?: string; eventSummary: ApiEventSummary }
  | { projection: "history"; jobId: string; type: string; status: string; completedAt: string | null; asOf: string; ownDecisionEvents: ApiJobEvent[] };
/** jobs.list's count of a summary's events (IR506): what the caller reads with jobs.events, and what the customer reads. */
export interface ApiEventSummary { count: number; customerVisible: number; notes: number; latest: { action: string; occurredAt: string } | null }
export interface ApiCounts { offerCount: number; activeCount: number; reviewCount: number; overdueCount: number }
export interface ApiCapacity { membershipId: string; date: string; availableSlots: Slot[]; assignedSlots: Slot[]; availableMinutes: number | null; assignedMinutes: number; unavailability: string | null }
export interface ApiMember { id: string; userId: string; displayName: string; role: string; qualifications?: { code: string; validFrom?: string; validUntil?: string | null; revokedAt?: string | null }[]; revokedAt?: string | null; validUntil?: string | null }
/** The qualifications a member holds at the instant, each once: not revoked, and inside its dates (IR1006). */
export function heldQualifications(m: Pick<ApiMember, "qualifications">, at: number): string[] {
  const held = (m.qualifications ?? []).filter((q) => !q.revokedAt && (!q.validFrom || Date.parse(q.validFrom) <= at) && (!q.validUntil || at < Date.parse(q.validUntil)));
  return [...new Set(held.map((q) => q.code))];
}
export interface ApiJobEvent { id: string; jobId: string; actorUserId: string | null; action: string; occurredAt: string }

/** One job of the company as the overview shows it. */
export interface PartnerJob {
  id: string; short: string; status: string; type: string; unit: string | null; address: string | null;
  slot: Slot | null; dueAt: string | null; offerExpiresAt: string | null; assignmentId: string | null; technicianId: string | null;
  /** the delegation ended (a history row): only the company’s own decisions stay, the job is no longer its work */
  isEnded?: boolean;
}

const KL_OFFSET = 8 * 3_600_000; // Asia/Kuala_Lumpur, no daylight saving
const day = 24 * 3_600_000;
const ymd = (ms: number) => new Date(ms + KL_OFFSET).toISOString().slice(0, 10);

/** The Monday–Sunday week (KL dates) of an instant. */
export function weekOf(nowIso: string): { from: string; to: string } {
  const local = Date.parse(nowIso) + KL_OFFSET;
  const weekday = (new Date(local).getUTCDay() + 6) % 7; // Monday 0
  const monday = Math.floor(local / day) * day - weekday * day;
  return { from: new Date(monday).toISOString().slice(0, 10), to: new Date(monday + 6 * day).toISOString().slice(0, 10) };
}

/** The period of the URL (from/to KL dates, at most 366 days) or this week, and its half-open instant range. */
export function period(nowIso: string, from?: string, to?: string): { from: string; to: string; fromAt: string; toAt: string; days: string[]; label: string } {
  const ok = (d?: string): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  let p = weekOf(nowIso);
  if (ok(from) && ok(to) && !isAfter(from, to) && Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) <= 365 * day) p = { from, to };
  const start = Date.parse(`${p.from}T00:00:00Z`) - KL_OFFSET, end = Date.parse(`${p.to}T00:00:00Z`) - KL_OFFSET + day;
  const days: string[] = [];
  for (let t = start; t < end && days.length < 31; t += day) days.push(ymd(t));
  const week = weekOf(nowIso);
  const named: [{ from: string; to: string }, string][] = [[week, "This week"], [shift(week, -7), "Last week"], [shift(week, 7), "Next week"]];
  const label = named.find(([w]) => p.from === w.from && p.to === w.to)?.[1] ?? "Period";
  return { ...p, fromAt: new Date(start).toISOString(), toAt: new Date(end).toISOString(), days, label };
}

/** A week moved by n days. */
export function shift(p: { from: string; to: string }, n: number) {
  const mv = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + n * day).toISOString().slice(0, 10);
  return { from: mv(p.from), to: mv(p.to) };
}

/** A Kuala Lumpur date (YYYY-MM-DD) as “21 Sept”, or “Mon 21 Sept” with the weekday, in the user's language. Call it
on the server: a browser's ICU can write a month differently, and the page would not hydrate. */
export function klDay(d: string, locale: Locale, weekday = false): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString(intlTag(locale), { timeZone: "UTC", day: "numeric", month: "short", ...(weekday && { weekday: "short" }) })
    .replaceAll(/[\u{A0}\u{2009}\u{202F}]/gu, " ").replace(",", "");
}
/** The period inside section titles ("Job progress — this week"). */
const periodWord: Record<string, string> = { "This week": "this week", "Last week": "last week", "Next week": "next week" };
/** The period choice of the overview and the job list (IR270): the URL's period, its words for the titles and the
three weeks around now, with Kuala Lumpur dates in the user's language. */
export function periodChoice(p: { from: string; to: string; label: string }, nowIso: string, i: I18n = EN) {
  const { t, display: { locale } } = i;
  const week = weekOf(nowIso);
  const range = (q: { from: string; to: string }) => `${klDay(q.from, locale)} – ${klDay(q.to, locale)}`;
  return {
    period: { value: `${p.from}|${p.to}`, custom: p.label === "Period", text: textOf(periodWord, p.label, t) ?? range(p), label: range(p) },
    periods: [{ label: "Last week", ...shift(week, -7) }, { label: "This week", ...week }, { label: "Next week", ...shift(week, 7) }]
      .map((o) => ({ value: `${o.from}|${o.to}`, label: `${t(o.label)} (${range(o)})` })),
  };
}

/** A jobs.list row with its unit name; the summary names the active assignment's technician (IR225). */
export function partnerJob(j: ApiPartnerJob, units: Map<string, string>): PartnerJob {
  if (j.projection === "offer") {
    return { id: j.jobId, short: j.jobId.slice(0, 8), status: j.status, type: j.type, unit: null, address: j.siteAddress, slot: firstSlot(j.candidateSlots), dueAt: j.dueAt, offerExpiresAt: j.status === "offered" ? j.offerExpiresAt : null, assignmentId: null, technicianId: null };
  }
  if (j.projection === "history") {
    return { id: j.jobId, short: j.jobId.slice(0, 8), status: j.status, type: j.type, unit: null, address: null, slot: null, dueAt: null, offerExpiresAt: null, assignmentId: null, technicianId: null, isEnded: true };
  }
  return {
    id: j.id, short: j.id.slice(0, 8), status: j.status, type: j.type, unit: units.get(j.unitId) ?? null, address: null,
    slot: j.scheduledSlot, dueAt: j.dueAt, offerExpiresAt: null, assignmentId: j.assignmentId, technicianId: j.technicianMembershipId ?? null,
  };
}

export type Bucket = "offered" | "unassigned" | "active" | "overdue" | "review" | "completed" | "other";
/** The progress bucket of a job: overdue is an assigned or started job whose work window has ended (IR89). */
export function bucket(j: PartnerJob, now: number): Bucket {
  // an open job whose delegation ended is not the company's work any more, as in summaries.activeCount (UI/UX loop R43)
  if (j.isEnded && j.status !== "completed") return "other";
  switch (j.status) {
    case "offered": {
      return "offered";
    }
    case "accepted": {
      return j.assignmentId ? "active" : UNASSIGNED;
    }
    case "assigned":
    case IN_PROGRESS: {
      return j.slot && Date.parse(j.slot.endAt) <= now ? "overdue" : "active";
    }
    case "rework_requested":
    case "on_hold": {
      return "active";
    }
    case "submitted": {
      return "review";
    }
    case "completed": {
      return "completed";
    }
  }
  return "other";
}

const typeText: Record<string, string> = { periodic: "Periodic inspection", reactive: "Repair", preventive: "Preventive maintenance" };
const label = (j: PartnerJob, t: T = en) => [j.short, j.unit ?? j.address ?? (textOf(typeText, j.type, t) ?? j.type)].filter(Boolean).join(" · ");
export const hhmm = (iso: string) => klTime(iso).slice(11);
/** "15 h", "3 d 8 h" or "45 min" until an instant (negative → "ended"), in the display language. */
export function until(iso: string, now: number, t: T = en): string {
  const m = Math.round((Date.parse(iso) - now) / 60_000);
  if (m <= 0) return t("ended");
  if (m < 60) return t("{n} min", { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t("{n} h", { n: h });
  return h % 24 ? t("{d} d {h} h", { d: Math.floor(h / 24), h: h % 24 }) : t("{d} d", { d: Math.floor(h / 24) });
}

export interface KpiTile { label: string; value: number; sub: string; href: string; link: string; tone?: "warn" | "crit" }
/** The five KPI tiles (DD-P01): offers, review and overdue from summaries.get; the accepted jobs without a technician
from the list, and in progress / scheduled as the summary's active jobs without them. Each opens the job list. */
export function kpis(counts: ApiCounts, jobs: PartnerJob[], now: number, names: Map<string, string>, range?: { from: string; to: string }, i: I18n = EN): KpiTile[] {
  const { t } = i;
  type Offered = PartnerJob & { offerExpiresAt: string }; // an offer with its answer deadline
  const list = (tab: string) => `/partner/jobs?tab=${tab}${range ? `&from=${range.from}&to=${range.to}` : ""}`; // the list with the same period
  const offers = jobs.filter((j): j is Offered => j.status === "offered" && j.offerExpiresAt !== null).toSorted((a, b) => Date.parse(a.offerExpiresAt) - Date.parse(b.offerExpiresAt));
  const unassigned = jobs.filter((j) => bucket(j, now) === UNASSIGNED);
  type Slotted = PartnerJob & { slot: Slot }; // a job with its visit window
  const running = jobs.filter((j): j is Slotted => (j.status === "assigned" || j.status === IN_PROGRESS) && j.slot !== null).toSorted((a, b) => Date.parse(a.slot.startAt) - Date.parse(b.slot.startAt));
  const next = running.find((j) => j.status === IN_PROGRESS) ?? running.find((j) => Date.parse(j.slot.endAt) > now);
  const review = jobs.filter((j) => j.status === "submitted");
  const active = Math.max(0, counts.activeCount - unassigned.length);
  const who = (id: string | null) => names.get(id ?? "") ?? t("Technician");
  const nextVisit = (j: NonNullable<typeof next>) => t(j.status === IN_PROGRESS ? "{name} on site from {time}" : "{name} starts {time}", { name: who(j.technicianId), time: relativeTime(j.slot.startAt, now, i) });
  // an empty tile says so in words, as Offers to answer does, instead of a bare dash (UI/UX loop R130)
  let activeSub = "—"; // jobs are running but none has a visit ahead
  if (next) activeSub = nextVisit(next);
  else if (active === 0) activeSub = t("No jobs in progress or scheduled");
  let reviewSub = "—"; // counted, but not on this page of jobs
  if (review[0]) reviewSub = t("{job} · awaiting review", { job: label(review[0], t) });
  else if (counts.reviewCount === 0) reviewSub = t("No reports to review");
  return [
    { label: t("Offers to answer"), value: counts.offerCount, sub: offers[0] ? t("{job} · expires in {left}", { job: offers[0].short, left: until(offers[0].offerExpiresAt, now, t) }) : t("No open offers"), href: list("offered"), link: t("link::Open offers") },
    { label: t("Awaiting assignment"), value: unassigned.length, sub: unassigned.length > 0 ? t("Accepted, no technician yet") : t("No jobs waiting for a technician"), href: "/partner/schedule", link: t("Assign"), tone: unassigned.length > 0 ? "warn" : undefined },
    {
      label: t("In progress / scheduled"), value: active, href: list("active"), link: t("View jobs"),
      sub: activeSub,
    },
    { label: t("Reports to review"), value: counts.reviewCount, sub: reviewSub, href: review.length === 1 ? `/partner/jobs/${review[0]?.id ?? ""}/review` : list("review"), link: t("Review") },
    { label: t("Overdue"), value: counts.overdueCount, sub: counts.overdueCount ? t("Past the due date or the work window") : t("No overdue jobs"), href: list("active"), link: t("View"), tone: counts.overdueCount ? "crit" : undefined },
  ];
}

export const BUCKETS: { id: Exclude<Bucket, "other">; label: string; tone: string }[] = [
  { id: "offered", label: "Offered", tone: "bg-warn/25" }, { id: UNASSIGNED, label: "Accepted · unassigned", tone: "bg-primary/20" },
  { id: "active", label: "Assigned / in progress", tone: "bg-primary" }, { id: "overdue", label: "Overdue", tone: "bg-crit/70" },
  { id: "review", label: "Submitted · in review", tone: "bg-warn" }, { id: "completed", label: "Completed", tone: "bg-ok" },
];
/** The progress bar: jobs per bucket with the same period as the list. */
export function progress(jobs: PartnerJob[], now: number) {
  const counts: Record<Exclude<Bucket, "other">, number> = { offered: 0, unassigned: 0, active: 0, overdue: 0, review: 0, completed: 0 };
  for (const j of jobs) {
    const b = bucket(j, now);
    if (b !== "other") Object.assign(counts, { [b]: entryOf(counts, b) + 1 });
  }
  const total = BUCKETS.reduce((s, b) => s + counts[b.id], 0);
  return { counts, total, completedPct: total ? Math.round((counts.completed / total) * 100) : 0 };
}

export interface ActionRow { kind: "offer" | "overdue" | "review" | "unassigned"; badge: string; title: string; detail: string; href: string; button: string }
/** Needs your action (DD-P01): offers to answer, ended work windows, submitted reports, accepted jobs without a technician. */
export function actions(jobs: PartnerJob[], now: number, names: Map<string, string>, i: I18n = EN): ActionRow[] {
  const { t, display } = i;
  const rows: ActionRow[] = [];
  const offered = jobs.filter((x) => x.status === "offered").toSorted((a, b) => Date.parse(a.offerExpiresAt ?? a.dueAt ?? "") - Date.parse(b.offerExpiresAt ?? b.dueAt ?? ""));
  for (const j of offered) {
    const detail = j.offerExpiresAt ? t("Answer by {time} ({left} left)", { time: showTime(j.offerExpiresAt, display), left: until(j.offerExpiresAt, now, t) }) : t("Answer the offer");
    rows.push({ kind: "offer", badge: t("Offer"), title: label(j, t), href: `/partner/jobs/${j.id}`, button: t("Respond"), detail });
  }
  for (const j of jobs) {
    if (j.slot === null || bucket(j, now) !== "overdue") continue;
    const ended = t("Work window ended {time}", { time: showTime(j.slot.endAt, display) });
    rows.push({ kind: "overdue", badge: t("Overdue"), title: label(j, t), detail: j.technicianId ? `${ended} · ${names.get(j.technicianId) ?? t(TECHNICIAN)}` : ended, href: `/partner/schedule?jobId=${j.id}`, button: t("Reassign") });
  }
  for (const j of jobs) {
    if (j.status !== "submitted") continue;
    const by = j.technicianId ? t("Report by {name} · awaiting review", { name: names.get(j.technicianId) ?? t("your technician") }) : t("Report · awaiting review");
    rows.push({ kind: "review", badge: t("Submitted"), title: label(j, t), detail: by, href: `/partner/jobs/${j.id}/review`, button: t("Review") });
  }
  for (const j of jobs) {
    if (bucket(j, now) !== UNASSIGNED) continue;
    const detail = j.dueAt ? t("No technician · due {time}", { time: showTime(j.dueAt, display) }) : t("No technician");
    rows.push({ kind: UNASSIGNED, badge: t("Accepted"), title: label(j, t), href: `/partner/schedule?jobId=${j.id}`, button: t("Assign"), detail });
  }
  return rows;
}

export const DAY_START = 8, DAY_END = 18; // the timeline runs 08:00–18:00 in Kuala Lumpur
/** Position (0–100 %) of an instant on the date's 08:00–18:00 timeline, clamped. */
export function timelinePct(iso: string, date: string): number {
  const start = Date.parse(`${date}T00:00:00Z`) - KL_OFFSET + DAY_START * 3_600_000;
  return Math.min(100, Math.max(0, ((Date.parse(iso) - start) / ((DAY_END - DAY_START) * 3_600_000)) * 100));
}

const SHORT_QUALIFICATIONS: Record<string, string> = { demo_indoor: "Indoor", demo_outdoor: "Outdoor", demo_electrical: "Electrical" };
/** A qualification in a compact list (“Indoor, Electrical”); an unknown code reads as its words. */
export const shortQualification = (code: string, t: T = en) => (textOf(SHORT_QUALIFICATIONS, code, t) ?? code.replace(/^demo_/, "").replaceAll('_', " "));
const UNAVAILABILITY: Record<string, string> = { annual_leave: "annual leave", sick: "sick leave", training: "training", public_holiday: "public holiday", other: "other" };
/** Why a technician is unavailable on a day (the members.setUnavailability types), in running text. */
export const unavailabilityLabel = (type: string, t: T = en) => (textOf(UNAVAILABILITY, type, t) ?? type.replaceAll('_', " "));

/** The qualifications of the company's technicians that end within 30 days (not revoked, not over yet), for the
Overview's warning: a technician without the unit's qualification cannot be assigned, so the renewal is uploaded first
(IR902). Null when none ends that soon. */
export function expiringGrants(members: ApiMember[], now: number, i: I18n = EN): { text: string } | null {
  const { t, display: { locale } } = i;
  const soon = onTeam(members, now).flatMap((m) => (m.qualifications ?? [])
    .map((q) => ({ name: m.displayName, until: q.validUntil ?? "", revoked: q.revokedAt }))
    .filter((q) => !q.revoked && q.until !== "" && Date.parse(q.until) > now && Date.parse(q.until) - now <= 30 * 86_400_000))
    .toSorted((a, b) => Date.parse(a.until) - Date.parse(b.until));
  const [first] = soon;
  if (!first) return null;
  const date = businessDay(first.until, locale);
  return soon.length === 1
    ? { text: t("1 qualification ends within 30 days ({name}, {date}) — upload its renewal before then: a technician without it cannot be assigned.", { name: first.name, date }) }
    : { text: t("{n} qualifications end within 30 days (the first {date}) — upload the renewals before then: a technician without them cannot be assigned.", { n: soon.length, date }) };
}

/** The technicians who can still work: access neither revoked by HQ nor past its end (IR575). The overview's timeline
and capacity list them; a former technician stays in Team & capacity and in job history. */
export const onTeam = (members: ApiMember[], now: number) => members.filter((m) => m.role === TECHNICIAN && !m.revokedAt && (!m.validUntil || Date.parse(m.validUntil) > now));
/** How many technicians each overview card shows; the rest are one link away (IR575). */
export const OVERVIEW_ROWS = 8;

export interface TimelineRow { id: string; name: string; sub: string; blocks: { left: number; width: number; text: string }[]; off: string | null }
/** Today's timeline per technician from members.capacity of the date (assigned slots inside 08:00–18:00), in Kuala
Lumpur hours like its axis: those with work or away first, by their first slot, then the free ones by name (IR575). */
export function timeline(today: ApiCapacity[], members: ApiMember[], date: string, t: T = en): TimelineRow[] {
  const cap = new Map(today.map((c) => [c.membershipId, c]));
  return members.filter((m) => m.role === TECHNICIAN).map((m) => {
    const c = cap.get(m.id);
    const blocks = (c?.assignedSlots ?? []).map((s) => {
      const left = timelinePct(s.startAt, date), right = timelinePct(s.endAt, date);
      return { left, width: Math.max(right - left, 0), text: `${hhmm(s.startAt)}–${hhmm(s.endAt)}` };
    }).filter((b) => b.width > 0);
    const quals = heldQualifications(m, Date.parse(`${date}T00:00:00+08:00`)).map((code) => shortQualification(code, t));
    return { id: m.id, name: m.displayName, sub: quals.slice(0, 2).join(", ") || t("Technician"), off: c?.unavailability ? unavailabilityLabel(c.unavailability, t) : null, blocks };
  }).toSorted((a, b) => Number(a.blocks.length === 0 && !a.off) - Number(b.blocks.length === 0 && !b.off) || (a.blocks[0]?.left ?? 100) - (b.blocks[0]?.left ?? 100) || a.name.localeCompare(b.name));
}

export interface CapacityRow { id: string; name: string; text: string; pct: number | null }
/** The period's team capacity: assigned ÷ available hours per technician (undefined availability shows “—”), the most
assigned first, then by name (IR575). */
export function capacity(days: ApiCapacity[][], members: ApiMember[], t: T = en): CapacityRow[] {
  const sum = new Map<string, { assigned: number; available: number | null }>();
  for (const list of days) {
    for (const c of list) {
      const s = sum.get(c.membershipId) ?? { assigned: 0, available: null };
      s.assigned += c.assignedMinutes;
      if (c.availableMinutes !== null) s.available = (s.available ?? 0) + c.availableMinutes;
      sum.set(c.membershipId, s);
    }
  }
  const h = (min: number) => t("{n} h", { n: Math.round((min / 60) * 10) / 10 });
  const of = (m: ApiMember) => sum.get(m.id) ?? { assigned: 0, available: null };
  return members.filter((m) => m.role === TECHNICIAN).toSorted((a, b) => of(b).assigned - of(a).assigned || a.displayName.localeCompare(b.displayName)).map((m) => {
    const s = of(m);
    const pct = s.available ? Math.min(100, Math.round((s.assigned / s.available) * 100)) : null;
    return { id: m.id, name: m.displayName, text: `${h(s.assigned)} / ${s.available === null ? "—" : h(s.available)} · ${pct === null ? "—" : `${String(pct)}%`}`, pct };
  });
}

/** Titles of the job events (jobs.events actions). */
export const jobEventTitle: Record<string, string> = {
  "job.created": "Job created", "job.offered": "Offer received from HQ", "offer.accepted": "Job accepted", "offer.declined": "Offer declined", offer_expired: "Offer expired",
  "offer.access_extended": "Access window extended", "job.assigned": "Technician assigned", "job.assignment_released": "Technician’s access ended — to be reassigned", "job.qualification_released": "Technician’s qualification ended — to be reassigned", "assignment.accepted": "Technician confirmed the slot", "assignment.cant_make": "Technician can’t make the slot",
  "job.checked_in": "Checked in on site", "job.started": "Work started", "job.paused": "Work paused", "job.resumed_work": "Work resumed", "job.submitted": "Report submitted",
  "partner.review": "Partner review", "job.reviewed": "Report reviewed", "job.review_accepted": "Report accepted", "job.review_returned": "Returned for rework", "job.rework_started": "Rework started", "job.costs_saved": "Costs saved", "job.held": "Job on hold",
  "job.resumed": "Job resumed", "job.cancelled": "Job cancelled", "job.reschedule_requested": "Reschedule requested", "proposal.sent": "Time proposed", "proposal.accepted": "Proposal accepted",
  "proposal.declined": "Proposal declined", "proposal.withdrawn": "Proposal withdrawn", "note.added": "Note added", "job.rated": "Customer rating", "job.problem_reported": "Problem reported",
  "job.follow_up_classified": "Follow-up classified", "job.warranty_claim_filed": "Warranty claim filed",
  "partner_proposal.sent": "Time change proposed to HQ", "partner_proposal.withdrawn": "Time change withdrawn", "partner_proposal.sent_to_client": "HQ asked the client about the time change",
  "partner_proposal.kept": "HQ kept the agreed time",
};

export interface ActivityRow { id: string; time: string; text: string; href: string }
/** The latest job events of the company's jobs, newest first, with the actor's name when it is a member; the time is
“today …” on the days next to now (IR44). */
export function activity(events: ApiJobEvent[], jobs: Map<string, PartnerJob>, members: ApiMember[], now: number, max = 6, i: I18n = EN): ActivityRow[] {
  const { t } = i;
  const byUser = new Map(members.map((m) => [m.userId, m.displayName]));
  return [...events].toSorted((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || b.id.localeCompare(a.id)).slice(0, max).map((e) => {
    const j = jobs.get(e.jobId);
    const who = e.actorUserId ? byUser.get(e.actorUserId) : null;
    const title = textOf(jobEventTitle, e.action, t) ?? e.action.replaceAll(/[._]/g, " ");
    return { id: e.id, time: relativeTime(e.occurredAt, now, i), text: `${title} — ${j ? label(j, t) : e.jobId.slice(0, 8)}${wrapped(who, " (", ")")}`, href: `/partner/history?jobId=${e.jobId}` };
  });
}
