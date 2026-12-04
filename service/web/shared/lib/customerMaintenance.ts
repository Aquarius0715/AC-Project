// Customer maintenance (FR-C09, FR-C17, DD-C09, DD-C17, IR113, IR110, IR237, Figma Client 07a–07p) from the Core API:
// the status tabs and the Origin filter, one row per request with what is next, the detail (preferred times, the
// proposal to answer, the plan visit, the technician once accepted, the accepted report, the rating), the notes and
// history from the job events, and the form checks. Pure code shared by the server loader and the client view; Vitest
// covers it. Texts in the display language and times in the user's display time zone (`i`, IR262).
import { EN, showDate, showSpan, showTime, translator, type I18n, type T, textOf } from "@ac/web/lib/i18n";
import { actionMessage } from "@ac/web/lib/actionMessage";
import type { Slot } from "@ac/web/lib/partnerOverview";
import type { IconName } from "@ac/web/components/Icon";
import { z } from "@ac/web/lib/zod";

const TIME_PROPOSED = "time_proposed";
const PERIODIC_PLAN = "periodic_plan";

/** The reasons a client gives when reporting a problem with a completed job (jobs.reportProblem). */
export const problemReason = z.enum(["same_problem", "new_damage", "not_completed", "other"]);
import { codePoints, wrapped } from "@ac/web/lib/text";
import { lookup } from "@ac/web/lib/lookup";
import { originOf, type Origin } from "@ac/web/lib/origin";
import { isAfter } from "@ac/web/lib/order";

export interface ApiClientRow {
  projection: "summary"; id: string; version: number; unitId: string; type: string; status: string; displayStatus: string; origin: string; dueAt: string;
  requestedSlot: Slot; scheduledSlot: Slot | null; preferredSlots: Slot[]; assignmentAcknowledgement: "pending" | "accepted" | "cant_make" | null;
}
interface ApiClientProposal { id: string; source: "hq" | "contractor"; slot: Slot; hold: { kind: "internal" | "contractor" }; message: string; replyBy: string; status: string; decidedAt: string | null; declineReason: string | null; declineComment: string | null }
interface ApiRating { stars: number; tags: string[]; comment: string | null; ratedAt: string; editableUntil: string }
export interface ApiClientJob {
  projection: "detail"; id: string; version: number; unitId: string; type: string; status: string; symptom: string; contactWindow: string | null; origin: string;
  planId: string | null; occurrenceAt: string | null; requestedSlot: Slot; preferredSlots: Slot[]; preferenceRound: number; slotProposal: ApiClientProposal | null;
  scheduledSlot: Slot | null; dueAt: string; completedAt: string | null; contractorOrgId: string | null; followUpOfJobId: string | null; followUpClass: "pending" | "rework" | "new_request" | null;
  rating: ApiRating | null; customerConfirmedAt: string | null; reportRefs: { reportId: string; reportVersion: number }[];
  /** the photos sent with the problem report this follow-up answers (IR437); absent in the demo data */
  problemPhotos?: { id: string; name: string; status: string }[];
  assignment: { acknowledgement: "pending" | "accepted" | "cant_make"; technicianName: string | null; scheduledStart: string; scheduledEnd: string; status: string } | null;
}

const en = translator("en");
/** “22 Sept, 10:00 am – 12:00 pm MYT” (both ends with their day when they fall on two days), in the display time zone. */
export const slotShort = (s: Slot, i: I18n = EN) => showSpan(s.startAt, s.endAt, i.display);
/** “Tue, 22 Sept, 10:00 am – 12:00 pm MYT”: with the weekday. */
export const slotLong = (s: Slot, i: I18n = EN) => showSpan(s.startAt, s.endAt, i.display, true);

/** The job history in the client's words (the shared titles are written for the service partner). */
const CLIENT_TITLE: Record<string, string> = {
  "job.created": "Request created", "job.offered": "HQ booked a service partner", "offer.accepted": "Service partner accepted", "offer.declined": "Service partner declined — HQ is rebooking",
  offer_expired: "HQ is rebooking", "offer.access_extended": "Service partner’s access extended", "job.assigned": "Technician assigned", "job.assignment_released": "Technician’s access ended — to be reassigned", "job.qualification_released": "Technician’s qualification ended — to be reassigned", "assignment.accepted": "Technician confirmed the time",
  "assignment.cant_make": "Technician can’t make it — HQ is rebooking", "partner.review": "Report checked by the service partner", "job.reviewed": "Report reviewed", "job.review_accepted": "Report accepted", "job.review_returned": "Returned for rework", // by the service partner or HQ: the client is not told who (review 2026-10-15); the decision since IR740
  "job.rated": "You rated the job", "job.problem_reported": "You reported a problem", "proposal.sent": "New time proposed", "partner_proposal.sent_to_client": "New time proposed", "job.follow_up_classified": "HQ reviewed your problem report", "proposal.accepted": "You accepted the proposed time",
  "proposal.declined": "You declined the proposed time", "job.reschedule_requested": "You asked for another time",
};
export const clientEventTitle = (action: string, shared: Record<string, string>, t: T = en) => {
  const sharedTitle = lookup(shared, action);
  return textOf(CLIENT_TITLE, action, t) ?? (sharedTitle ? t(sharedTitle) : action.replaceAll(/[._]/g, " "));
};
const sameSlot = (a: Slot | null, b: Slot | null) => !!a && !!b && Date.parse(a.startAt) === Date.parse(b.startAt) && Date.parse(a.endAt) === Date.parse(b.endAt);

export type StatusTab = "all" | "reply" | "requested" | "scheduled" | "progress" | "completed" | "cancelled";
export const STATUS_TABS: [StatusTab, string][] = [["all", "All"], ["reply", "Needs your reply"], ["requested", "Requested"], ["scheduled", "Scheduled"], ["progress", "In progress"], ["completed", "Completed"], ["cancelled", "Cancelled"]];
/** The tab of a request: Needs your reply = a pending proposal; Scheduled = a time is agreed (offered … assigned). */
const TAB_OF = new Map<string, StatusTab>([
  [TIME_PROPOSED, "reply"], ["requested", "requested"], ["offered", "scheduled"], ["accepted", "scheduled"], ["assigned", "scheduled"], ["completed", "completed"], ["cancelled", "cancelled"],
]);
export const tabOf = (displayStatus: string): StatusTab => TAB_OF.get(displayStatus) ?? "progress";
const ORDER = [TIME_PROPOSED, "requested", "in_progress", "rework_requested", "submitted", "offered", "accepted", "assigned", "on_hold", "completed", "cancelled"];

export interface ClientRow { id: string; short: string; unit: string; place: string; origin: Origin; type: string; status: string; tab: StatusTab; line: string; icon: IconName; warn: boolean }
const TYPE: Record<string, string> = { reactive: "Repair", preventive: "Preventive maintenance", periodic: "Periodic inspection", installation: "Installation" };
/** What a requested job waits for: the preferred times (not confirmed yet), HQ booking the plan visit, or HQ. */
function requestedLine(j: ApiClientRow, isPlan: boolean, slot: (s: Slot) => string, t: T): string {
  const first = j.preferredSlots.at(0);
  if (!first) return isPlan ? t("Plan visit {slot} · HQ is booking it", { slot: slot(j.requestedSlot) }) : t("Waiting for HQ");
  const more = j.preferredSlots.length - 1;
  return more > 0 ? t("Preferred {slot} · +{n} more (not confirmed yet)", { slot: slot(first), n: more }) : t("Preferred {slot} (not confirmed yet)", { slot: slot(first) });
}
/** A booked partner without a technician: the plan visit, a time already confirmed, or — until the contractor assigns —
one of the preferred times (IR636). */
function bookedLine(j: ApiClientRow, isPlan: boolean, slot: (s: Slot) => string, t: T): string {
  if (isPlan) return t("Scheduled {slot} · booking the technician", { slot: slot(j.scheduledSlot ?? j.requestedSlot) });
  if (j.scheduledSlot) return t("Confirmed {slot} · booking the technician", { slot: slot(j.scheduledSlot) });
  return t("Service partner booked · one of your preferred times, confirmed when a technician is assigned");
}
/** One request of the list (Figma 07a): unit and place, origin, type and what is next — business status order. */
export function clientRows(rows: ApiClientRow[], unit: (id: string) => { name: string; place: string }, i: I18n = EN, now = NaN): ClientRow[] {
  const { t } = i;
  const slot = (s: Slot) => slotShort(s, i);
  return [...rows].toSorted((a, b) => ORDER.indexOf(a.displayStatus) - ORDER.indexOf(b.displayStatus) || Date.parse(a.dueAt) - Date.parse(b.dueAt)).map((j) => {
    const u = unit(j.unitId);
    const isPlan = j.origin === PERIODIC_PLAN;
    let line: string; // every case below sets it
    let isWarn = false;
    let icon: IconName = "time";
    switch (j.displayStatus) {
      case TIME_PROPOSED: { [line, isWarn, icon] = [t("A new visit time needs your reply — nothing is booked until you accept"), true, "swap"]; break;
      }
      case "requested": {
        // every preferred time already over: the request still read "(not confirmed yet)" with a past date (IR915)
        const isLate = j.preferredSlots.length > 0 && j.preferredSlots.every((s) => Date.parse(s.endAt) <= now);
        [line, isWarn] = isLate ? [t("Your preferred times have passed and nothing is booked yet — contact HQ or send a new request"), true] : [requestedLine(j, isPlan, slot, t), false];
        break;
      }
      case "completed": { icon = "success"; line = j.scheduledSlot ? t("Completed · visit {slot} · report available", { slot: slot(j.scheduledSlot) }) : t("Completed · report available"); break;
      }
      case "cancelled": { [line, icon] = [t("Cancelled"), "cancelled"]; break;
      }
      case "offered": case "accepted": { line = bookedLine(j, isPlan, slot, t); break;
 }
      default: {
        // a visit whose time is over while the job still waits for its start read as a future "Confirmed …" (IR915)
        if (j.status === "assigned" && j.scheduledSlot && Date.parse(j.scheduledSlot.endAt) <= now) {
          [line, isWarn, icon] = [t("The visit time {slot} has passed and no visit is recorded — contact HQ if nobody came", { slot: slot(j.scheduledSlot) }), true, "warning"];
          break;
        }
        line = `${t(isPlan ? "Scheduled {slot}" : "Confirmed {slot}", { slot: j.scheduledSlot ? slot(j.scheduledSlot) : "" })}${j.assignmentAcknowledgement === "accepted" ? t(" · technician confirmed") : ""}`;
      }
    }
    return { id: j.id, short: j.id.slice(0, 8), unit: u.name, place: u.place, origin: originOf(j.origin), type: t(isPlan ? "Periodic inspection" : lookup(TYPE, j.type) ?? j.type), status: j.displayStatus, tab: tabOf(j.displayStatus), warn: isWarn, line, icon };
  });
}

/** The detail facts (Figma 07b): unit, origin and type, follow-up, request, the agreed time, the technician once accepted. */
export function detailFacts(j: ApiClientJob, unit: { name: string; place: string }, i: I18n = EN, now = NaN): [string, string][] {
  const { t } = i;
  const isPlan = j.origin === PERIODIC_PLAN;
  const out: [string, string][] = [[t("Unit"), `${unit.name}${wrapped(unit.place, " · ")}`], [t("Origin · type"), isPlan ? t("Periodic plan · visit {date}", { date: j.occurrenceAt ? showDate(j.occurrenceAt, i.display) : "" }) : t("Client request · {type}", { type: t(lookup(TYPE, j.type) ?? j.type) })]];
  if (j.followUpOfJobId) out.push([t("Follow-up of"), `${j.followUpOfJobId.slice(0, 8)} · ${followUpText(j.followUpClass, t)}`]);
  if (!isPlan && j.symptom) out.push([t("Request"), `“${j.symptom}”`]);
  const photos = (j.problemPhotos ?? []).filter((p) => p.status === "ready").length; // HQ and the technician see them too (IR437)
  if (photos) out.push([t("Your photos"), t(photos === 1 ? "1 photo sent with your report" : "{n} photos sent with your report", { n: photos })]);
  if (j.contactWindow) out.push([t("Contact window"), j.contactWindow]);
  // a visit whose time is over while the job still waits for its start says so, as the list does (IR915, IR917)
  const isPast = j.status === "assigned" && !!j.scheduledSlot && Date.parse(j.scheduledSlot.endAt) <= now;
  const passed = (text: string) => (isPast ? t("{slot} · passed — no visit is recorded; contact HQ if nobody came", { slot: text }) : text);
  if (j.scheduledSlot && j.slotProposal?.status !== "pending") out.push([t(isPlan ? "Scheduled" : "Confirmed time"), passed(isPlan ? t("{slot} · set by HQ from your plan", { slot: slotLong(j.scheduledSlot, i) }) : slotLong(j.scheduledSlot, i))]);
  if (!isPlan && !j.scheduledSlot && ["offered", "accepted"].includes(j.status)) out.push([t("Confirmed time"), t("being arranged — it will be one of your preferred times, and you are told when the service partner assigns a technician")]);
  const a = j.assignment;
  if (a?.acknowledgement === "accepted") out.push([t("Technician"), `${a.technicianName ?? t("your technician")} · ${t(j.contractorOrgId ? "service partner" : "HQ")}`]);
  if (a?.acknowledgement !== "accepted" && j.scheduledSlot && ["offered", "accepted", "assigned"].includes(j.status)) out.push([t("Technician"), t("being confirmed — the name shows once the technician accepts")]);
  return out;
}
const FOLLOW_UP = new Map([["rework", "Rework (free)"], ["new_request", "New request"]]);
export const followUpText = (c: ApiClientJob["followUpClass"], t: T = en) => t(FOLLOW_UP.get(c ?? "") ?? "Under HQ review");

const RANK = ["1st", "2nd", "3rd"];
/** The preferred times with the booked one marked (request origin, open jobs). */
export function preferredLines(j: ApiClientJob, i: I18n = EN): { text: string; note: string | null }[] {
  return j.origin === PERIODIC_PLAN || ["completed", "cancelled"].includes(j.status) ? [] : j.preferredSlots.map((s, k) => {
    const rank = RANK.at(k);
    return { text: `${rank ? i.t(rank) : String(k + 1)} · ${slotLong(s, i)}`, note: sameSlot(s, j.scheduledSlot) ? i.t("booked") : null };
  });
}

/** The proposal to answer (Figma 07k): who proposes, the time, who comes, the message and the reply deadline. */
export function proposalCard(j: ApiClientJob, now: number, i: I18n = EN) {
  const { t } = i;
  const p = j.slotProposal;
  if (p?.status !== "pending") return null;
  return {
    id: p.id, title: t(p.source === "contractor" ? "Your service partner asks for another time (via HQ)" : "HQ proposes a new time"), when: slotLong(p.slot, i),
    who: t(p.hold.kind === "contractor" ? "A service partner technician (name shown once assigned)" : "An HQ technician (name shown once confirmed)"),
    message: p.message, replyBy: showTime(p.replyBy, i.display), late: Date.parse(p.replyBy) <= now,
  };
}
const DECLINE_REASON: Record<string, string> = { not_home: "not at home", too_late: "too late", other: "other" };
/** The declined-proposal notice shown while HQ looks again (Figma 07m). */
export const declinedNotice = (j: ApiClientJob, t: T = en) => {
  return (j.status === "requested" && j.slotProposal?.status === "declined"
    ? t("You declined the proposed time ({reason}). HQ is looking at your new times.", { reason: t(DECLINE_REASON[j.slotProposal.declineReason ?? "other"] ?? (j.slotProposal.declineReason ?? "other").replaceAll('_', " ")) }) : null);
};

/** A plan visit the client may move (Figma 07n): an agreed plan visit at least 48 h ahead (IR113). */
export function planVisit(j: ApiClientJob, now: number, t: T = en): { can: boolean; why: string | null } | null {
  if (j.origin !== PERIODIC_PLAN || !["offered", "accepted", "assigned"].includes(j.status)) return null;
  const start = j.scheduledSlot ? Date.parse(j.scheduledSlot.startAt) : null;
  return start !== null && start - now < 48 * 3_600_000 ? { can: false, why: t("Less than 48 h before the visit — contact HQ to change it.") } : { can: true, why: null };
}

/** What a completed job offers (IR110, DD-C17): Confirm & rate for 7 days, editing the rating until editableUntil. */
/** The feedback line under a completed job: the stars are drawn by the screen (DEC-74), `text` is what follows them. */
export function feedback(j: ApiClientJob, now: number, i: I18n = EN): { kind: "rate" | "edit" | "rated" | "none"; text: string; stars?: number; report: boolean } {
  const { t } = i;
  if (j.status !== "completed") return { kind: "none", text: "", report: false };
  // jobs.reportProblem: within 7 days of completion (IR127 item 2), rated or not
  const isOpen = !j.completedAt || now < Date.parse(j.completedAt) + 7 * 86_400_000;
  const r = j.rating;
  if (!r) {
    return isOpen ? { kind: "rate", text: t("Is everything working? Your confirmation closes the job."), report: true } : { kind: "none", text: t("Confirmed automatically after 7 days."), report: false };
  }
  const isEditable = now < Date.parse(r.editableUntil);
  return { kind: isEditable ? "edit" : "rated", stars: r.stars, report: isOpen, text: `${r.tags.length > 0 ? ` · ${r.tags.map((x) => t(x)).join(", ")}` : ""}${isEditable ? t(" · editable until {when}", { when: showTime(r.editableUntil, i.display) }) : ""}` };
}
export const RATING_TAGS = ["On time", "Clean work", "Explained clearly", "Polite", "Fixed the problem"];
export const PROBLEMS: { id: "same_problem" | "new_damage" | "not_completed" | "other"; label: string }[] = [
  { id: "same_problem", label: "Same problem again" }, { id: "new_damage", label: "New damage" }, { id: "not_completed", label: "Work not completed" }, { id: "other", label: "Other" },
];

/** The 3 preferred times (IR113 item 2): exactly 3, each 1–4 h, starting on a later day than today in Kuala Lumpur (the
backend's rule, whatever the display time zone), all different; an incomplete date or time is not a time yet. */
export function preferredError(slots: Slot[], now: number, count = 3, t: T = en): string | null {
  if (slots.length !== count) return t("Give {n} preferred times.", { n: count });
  if (slots.some((s) => !s.startAt || !s.endAt)) return t("Enter the date and both times of each preferred time.");
  const today = new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
  const keys = new Set<string>();
  for (const s of slots) {
    const h = (Date.parse(s.endAt) - Date.parse(s.startAt)) / 3_600_000;
    if (!(h >= 1 && h <= 4)) return t("Each time is 1–4 hours long.");
    if (!isAfter(new Date(Date.parse(s.startAt) + 8 * 3_600_000).toISOString().slice(0, 10), today)) return t("Times start on a later day than today (Kuala Lumpur).");
    const k = `${String(Date.parse(s.startAt))}-${String(Date.parse(s.endAt))}`;
    if (keys.has(k)) return t(count === 3 ? "The 3 times must be different." : "The times must be different.");
    keys.add(k);
  }
  return null;
}
/** The contact window rule (IR64, IR90): up to 200 characters without an e-mail address or a phone number. */
// the symptom length the API checks (jobs.create): the trimmed text, counted in code points (characters), as the API counts it
export function symptomLength(v: string): number {
  return codePoints(v.trim());
}

export function contactError(v: string, tr: T = en): string | null {
  const t = v.trim();
  if (codePoints(t) > 200) return tr("Up to 200 characters.");
  // NFKC reads full-width digits, hyphens, parentheses, plus and "＠" as the ASCII ones, and \p{Nd} is a digit of any script (IR640)
  const folded = t.normalize("NFKC");
  const hasContact = folded.includes("@") || /\p{Nd}{7,}/u.test(folded.replaceAll(/[\s\-()+]/g, ""));
  return hasContact ? tr("No e-mail addresses or phone numbers — use HH:mm for times (example: Weekdays 09:00-18:00).") : null;
}

/** The client's notes and the job history from jobs.events (internal notes never reach the client, IR42). */
export interface ApiClientEvent { id: string; action: string; occurredAt: string; actorUserId: string | null; note: { visibility: string; message: string } | null }
export function notesOf(events: ApiClientEvent[], me: string, i: I18n = EN): { id: string; who: string; at: string; text: string }[] {
  return events.filter((e): e is typeof e & { note: NonNullable<typeof e.note> } => e.note?.visibility === "customer").toSorted((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))
    .map((e) => ({ id: e.id, who: i.t(e.actorUserId === me ? "You" : "Coordinator"), at: showTime(e.occurredAt, i.display), text: e.note.message }));
}

/** Readable refusals of the client's maintenance actions. */
export function clientJobRefusal(f: { code: string; messageKey: string; fieldErrors: Record<string, string>; retryAfterSeconds?: number | null }, t: T = en): string {
  const keys: Record<string, string> = {
    "error.invalidState": "not possible in the request's current state", "error.versionConflict": "the request changed meanwhile — the latest state is shown",
    "errors.reschedule_too_late": "less than 48 h before the visit — contact HQ", "errors.rating_locked": "the rating can no longer be changed",
    "errors.proposal_expired": "the proposal has expired — HQ will look again", "errors.proposal_unavailable": "the proposed time can no longer be booked — HQ will look again", "error.slotRules": "the times break the rules (1–4 h, from tomorrow, all different)",
    "errors.contact_details_forbidden": "no e-mail addresses or phone numbers in the contact window", "error.length": "wrong length", "error.count": "wrong number of entries",
    "error.invalidFile": "photos must be JPEG or PNG up to 5 MiB", "error.unitArchived": "the unit is archived", "error.required": "required", "error.invalid": "not a valid value",
  };
  const fields = Object.entries(f.fieldErrors).map(([k, v]) => `${k}: ${textOf(keys, v, t) ?? v}`);
  if (fields.length > 0) return fields.join(" · ");
  const known = textOf(keys, f.messageKey, t);
  if (known) return f.code === "CONFLICT" ? t("Not saved: {reason}.", { reason: known }) : `${known}.`;
  if (f.code === "NOT_FOUND") return t("The request no longer exists.");
  return actionMessage({ ...f, fieldErrors: {} }, t); // the write limit's wait and other codes (IR380)
}
