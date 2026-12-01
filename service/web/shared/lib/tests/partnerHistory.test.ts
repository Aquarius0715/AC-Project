// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { byUser, channelText, CLIENT_HIDDEN_ACTIONS, communicationRefusal, customerVisible, eventItem, eventSummary, historyRow, noteMode, periodOf, sortOf, tabCounts, tabOf, visibleRows, type ApiEvent } from "@ac/web/lib/partnerHistory";
import type { ApiMember, ApiPartnerJob } from "@ac/web/lib/partnerOverview";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { must } from "./must";

const IN_PROGRESS = "in_progress";
const OFFER_ACCEPTED = "offer.accepted";
const TEXT_2026_09_21T01_05_00Z = "2026-09-21T01:05:00Z";
const TEXT_2026_09_20T00_00_00Z = "2026-09-20T00:00:00Z";
const PARTNER_PROPOSAL_SENT = "partner_proposal.sent";
const VALIDATION_2 = "VALIDATION";
const ERROR_VALIDATION = "error.validation";

const historyRowOf = (...args: Parameters<typeof historyRow>) => must(historyRow(...args)); // the historyRow a test expects

const MS = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
const ms = translator("ms");

type SummaryJob = Extract<ApiPartnerJob, { projection: "summary" }>;
const NOW = Date.parse("2026-09-21T01:30:00Z"); // Mon 09:30 KL
const slot = (s: string, e: string) => ({ startAt: s, endAt: e });
const members: ApiMember[] = [{ id: "m-a", userId: "u-a", displayName: "tech-external-a", role: "technician" }, { id: "m-c", userId: "u-c", displayName: "contractor-a", role: "contractor" }];
const names = new Map(members.map((m) => [m.id, m.displayName]));
const units = new Map([["u1", "Office AC"]]);
const auditEvent = (id: string, action: string, at: string, note: ApiEvent["note"] = null, actor: string | null = "u-c"): ApiEvent => ({ jobId: "j", actorUserId: actor, occurredAt: at, id, action, note });
const summary = (over: Partial<SummaryJob>, evs: ApiEvent[] = []): SummaryJob => {
  return ({
    projection: "summary", id: "job-1-aaaa", version: 7, unitId: "u1", type: "reactive", status: IN_PROGRESS, dueAt: "x", requestedSlot: slot("a", "b"), scheduledSlot: slot("2026-09-21T01:00:00Z", "2026-09-21T03:00:00Z"),
    assignmentId: "as", displayStatus: IN_PROGRESS, technicianMembershipId: "m-a", assignmentAcknowledgement: "accepted", accessValidFrom: "2026-09-14T00:00:00Z", accessValidUntil: "2026-09-25T16:00:00Z", origin: "client_request", eventSummary: eventSummary(evs), ...over,
  });
};
const history = (jobId: string, evs: ApiEvent[]): ApiPartnerJob => ({ projection: "history", type: "periodic", status: "completed", completedAt: null, asOf: "2026-09-20T16:00:00Z", ownDecisionEvents: evs, jobId });
const events = [
  auditEvent("e1", OFFER_ACCEPTED, "2026-09-18T00:30:00Z"),
  auditEvent("e2", "note.added", "2026-09-20T06:05:00Z", { visibility: "internal", message: "Missing filter photo" }),
  auditEvent("e3", "job.started", TEXT_2026_09_21T01_05_00Z, null, "u-a"),
  auditEvent("e4", "note.added", "2026-09-20T02:00:00Z", { visibility: "customer", message: "Arriving at 09:00" }, "u-x"),
];

describe("partner job history", () => {
  it("summarises a job with its events", () => {
    const r = historyRowOf(summary({}, events), NOW, units, names);
    expect([r.title, r.sub, r.tech, r.last, r.badge, r.tab, r.delegation, r.version, r.origin]).toEqual<unknown[]>([
      "Office AC", "4 events · 3 customer-visible · 2 notes · delegation until 26 Sept 2026, 12:00 am MYT", { name: "tech-external-a", sub: "accepted the slot" },
      { title: "Work started", at: TEXT_2026_09_21T01_05_00Z, when: "today 9:05 am MYT" }, { text: "In progress", tone: "primary" }, "active", "until 26 Sept 2026, 12:00 am MYT", 7, "client_request",
    ]);
    const overdue = historyRowOf(summary({ status: "assigned", scheduledSlot: slot("2026-09-20T01:00:00Z", "2026-09-20T03:00:00Z") }), NOW, units, names);
    expect([overdue.badge, overdue.overdue, overdue.sub, overdue.last]).toEqual([{ text: "Overdue", tone: "crit" }, true, "0 events · 0 customer-visible · 0 notes · delegation until 26 Sept 2026, 12:00 am MYT", null]);
    const unassigned = historyRowOf(summary({ status: "accepted", technicianMembershipId: null, assignmentAcknowledgement: null }), NOW, units, names);
    expect(unassigned.tech).toEqual({ name: "Unassigned", sub: "assign in Schedule", tone: "crit" });
    const h = historyRowOf(history("job-9-hhhh", [must(events[0])]), NOW, units, names);
    expect([h.tab, h.ended, h.sub, h.badge.text, h.version]).toEqual(["ended", true, "1 own decision event · delegation ended 21 Sept 2026, 12:00 am MYT (read-only snapshot)", "Completed", null]);
    expect(historyRow({ projection: "offer", status: "offered", jobId: "j", jobVersion: 1, offerId: "o", type: "reactive", siteAddress: null, requestedSlot: slot("a", "b"), dueAt: "x", offerExpiresAt: "x", candidateSlots: [] }, NOW, units, names)).toBeNull();
  });

  it("filters, counts and orders the rows", () => {
    const rows = [
      historyRowOf(summary({ id: "a", status: "submitted" }, [auditEvent("x", "job.submitted", TEXT_2026_09_20T00_00_00Z)]), NOW, units, names),
      historyRowOf(summary({ id: "b", status: "completed" }, [auditEvent("y", "job.reviewed", "2026-09-21T00:00:00Z")]), NOW, units, names),
      historyRowOf(summary({ id: "c", status: "accepted" }, [auditEvent("z", OFFER_ACCEPTED, "2026-09-19T00:00:00Z")]), NOW, units, names),
      historyRowOf(history("d", []), NOW, units, names),
    ];
    expect(tabCounts(rows)).toEqual({ all: 4, active: 1, review: 1, completed: 1, ended: 1 });
    expect(visibleRows(rows, "all", "latest").map((r) => r.id)).toEqual(["b", "a", "c", "d"]);
    expect(visibleRows(rows, "all", "status").map((r) => r.id)).toEqual(["c", "a", "b", "d"]);
    expect(visibleRows(rows, "ended", "latest").map((r) => r.id)).toEqual(["d"]);
    expect([tabOf("review"), tabOf("x"), sortOf("status"), sortOf(), periodOf("all"), periodOf("x")]).toEqual(["review", "all", "status", "latest", "all", "90d"]);
  });

  it("builds the timeline rows and who can see them", () => {
    const users = byUser(members, "u-me");
    expect(customerVisible(must(events[1]))).toBe(false);
    expect([customerVisible(auditEvent("p", PARTNER_PROPOSAL_SENT, TEXT_2026_09_20T00_00_00Z)), customerVisible(auditEvent("k", "job.costs_saved", TEXT_2026_09_20T00_00_00Z))]).toEqual([false, false]); // IR442
    expect(eventSummary([...events, auditEvent("p", PARTNER_PROPOSAL_SENT, "2026-09-22T00:00:00Z")])).toEqual({ count: 5, customerVisible: 3, notes: 2, latest: { action: PARTNER_PROPOSAL_SENT, occurredAt: "2026-09-22T00:00:00Z" } });
    expect(eventItem(must(events[1]), users)).toEqual({ id: "e2", title: "Note added", detail: "“Missing filter photo” · internal · by contractor-a", at: "20 Sept 2026, 2:05 pm MYT", badge: "internal" });
    expect(eventItem(must(events[3]), users)).toMatchObject({ badge: "customer", detail: "“Arriving at 09:00” · customer" }); // someone outside the company is not named
    expect(eventItem(auditEvent("m", OFFER_ACCEPTED, TEXT_2026_09_20T00_00_00Z, null, "u-me"), users).detail).toBe("by you");
    // IR740 (B-22): the review's event names its decision, so a return no longer reads as a green "Report reviewed"
    expect(eventItem(auditEvent("ra", "job.review_accepted", TEXT_2026_09_20T00_00_00Z), users)).toMatchObject({ title: "Report accepted", tone: "ok" });
    expect(eventItem(auditEvent("rr", "job.review_returned", TEXT_2026_09_20T00_00_00Z), users)).toMatchObject({ title: "Returned for rework", tone: "warn" });
    expect([channelText("inApp"), channelText("email"), channelText("whatsapp")]).toEqual(["in-app", "email", "WhatsApp"]);
    expect(eventItem(auditEvent("r", "job.rework_started", TEXT_2026_09_20T00_00_00Z, null, null), users)).toMatchObject({ detail: "by system", tone: "warn", badge: "customer" });
  });

  it("decides what the communication form may do and names refusals", () => {
    expect(noteMode({ ended: false, status: IN_PROGRESS })).toEqual({ kind: "note", button: "Save note & create preview" });
    expect(noteMode({ ended: false, status: "completed" })).toMatchObject({ kind: "preview", text: "Notes are closed on completed jobs — only the preview is created." });
    expect(noteMode({ ended: true, status: "completed" }).kind).toBe("closed");
    expect(communicationRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { recipientMembershipId: "errors.recipient_ineligible" } })).toBe("Recipient: not a recipient of this job — choose one from the list");
    expect(communicationRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { message: "error.length" } })).toBe("Message: 1–2000 characters");
    expect(communicationRefusal({ code: "CONFLICT", messageKey: "error.invalidState", fieldErrors: {} })).toMatch(/^Notes are closed/);
    expect(communicationRefusal({ code: "UNAVAILABLE", messageKey: "error.unavailable", fieldErrors: {} })).toMatch(/your text is kept; retry/);
  });

  it("words the history in Malay with the times in the display time zone (IR278)", () => {
    const r = historyRowOf(summary({}, events), NOW, units, names, MS);
    expect([r.sub, r.tech.sub, r.last, r.badge.text]).toEqual([
      "4 peristiwa · 3 boleh dilihat pelanggan · 2 nota · delegasi hingga 26 Sep 2026, 1:00 PG GMT+9", "menerima slot",
      { title: "Kerja dimulakan", at: TEXT_2026_09_21T01_05_00Z, when: "hari ini 10:05 PG GMT+9" }, "Sedang berjalan",
    ]);
    const h = historyRowOf(history("job-9-hhhh", [must(events[0])]), NOW, units, names, MS);
    expect([h.title, h.sub, h.delegation, h.tech.sub]).toEqual(["Pemeriksaan berkala", "1 peristiwa keputusan sendiri · delegasi tamat 21 Sep 2026, 1:00 PG GMT+9 (rakaman baca sahaja)", "tamat — sejarah sahaja", "tidak ditunjukkan selepas delegasi"]);
    expect(eventItem(must(events[1]), byUser(members, "u-me", ms), MS)).toMatchObject({ title: "Nota ditambah", detail: "“Missing filter photo” · dalaman · oleh contractor-a", at: "20 Sep 2026, 3:05 PTG GMT+9" });
    expect(eventItem(auditEvent("m", OFFER_ACCEPTED, TEXT_2026_09_20T00_00_00Z, null, "u-me"), byUser(members, "u-me", ms), MS).detail).toBe("oleh anda");
    expect(noteMode({ ended: false, status: "completed" }, ms)).toEqual({ kind: "preview", button: "Cipta pratonton", add: true, text: "Nota ditutup untuk kerja yang selesai — hanya pratonton dicipta." });
    expect(communicationRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { message: "error.required" } }, ms)).toBe("Mesej: diperlukan");
  });
});

describe("the actions a client does not read (IR442, IR506)", () => {
  it("match the Core API's clientHiddenActions", () => {
    const go = readFileSync(new URL("../../../../api/internal/modules/maintenance/jobs.go", import.meta.url), "utf8");
    // the Go side is the SQL list itself: const clientHiddenActions = "'job.costs_saved','…'" + "…"
    const list = /const clientHiddenActions = ((?:"[^"]*"\s*\+?\s*)+)/.exec(go)?.[1] ?? "";
    expect(list.matchAll(/'([^']+)'/g).map((m) => m[1]).toArray()).toEqual(CLIENT_HIDDEN_ACTIONS);
  });
});
