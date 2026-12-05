import { describe, expect, it } from "vitest";
import { alertRows, currentJobOfUnit, dayTimeline, isToday, kpis, reportRows, sortOf, tabOf, techRow, type ApiTechJobRow } from "@ac/web/lib/techOverview";
import type { ApiAlert } from "@ac/web/lib/alerts";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { must } from "./must";

const IN_PROGRESS = "in_progress";
const TEXT_2026_09_21T02_00_00Z = "2026-09-21T02:00:00Z";
const TEXT_2026_09_21T04_00_00Z = "2026-09-21T04:00:00Z";

const techRowOf = (...args: Parameters<typeof techRow>) => must(techRow(...args)); // the techRow a test expects

const MS = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });

const NOW = Date.parse("2026-09-21T03:45:00Z"); // Mon 11:45 KL
const slot = (s: string, e: string) => ({ startAt: s, endAt: e });
const units = new Map([["u1", "Bedroom AC"], ["u2", "Server room AC"]]);
type SummaryRow = Extract<ApiTechJobRow, { projection: "summary" }>;
const row = (over: Partial<SummaryRow>): SummaryRow => {
  return ({
    projection: "summary", id: "job-1-aaaa", version: 3, unitId: "u1", type: "reactive", status: "assigned", severity: "normal", dueAt: "x", requestedSlot: slot("a", "b"),
    scheduledSlot: slot("2026-09-21T06:00:00Z", "2026-09-21T08:00:00Z"), origin: "client_request", assignmentAcknowledgement: "accepted", ...over,
  });
};

describe("technician overview", () => {
  it("states what the technician can do with each job", () => {
    const later = techRowOf(row({}), NOW, units);
    expect([later.badge.text, later.line, later.today, later.opensAt, later.ackPending]).toStrictEqual(["Work not started", "Repair · window 21 Sept, 2:00 – 4:00 pm MYT · opens today 2:00 pm MYT (read-only until then)", true, "2026-09-21T06:00:00Z", false]);
    const pending = techRowOf(row({ assignmentAcknowledgement: "pending", scheduledSlot: slot("2026-09-23T02:00:00Z", "2026-09-23T04:00:00Z") }), NOW, units);
    expect([pending.badge, pending.ackPending, pending.today, pending.line]).toStrictEqual([{ text: "Not accepted", tone: "warn" }, true, false, "Repair · window 23 Sept, 10:00 am – 12:00 pm MYT · new assignment — review and accept it"]);
    expect(techRowOf(row({ status: "completed", scheduledSlot: slot("2026-09-14T00:00:00Z", "2026-09-20T00:00:00Z") }), NOW, units).slotText).toBe("14 Sept, 8:00 am – 20 Sept, 8:00 am MYT");
    const running = techRowOf(row({ status: IN_PROGRESS, severity: "critical", scheduledSlot: slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z) }), NOW, units);
    // 11:45: the last 15 minutes before unsaved input is discarded (IR89, Figma Technician 01)
    expect([running.badge.text, running.line]).toStrictEqual(["In progress", "Repair · window 21 Sept, 10:00 am – 12:00 pm MYT · critical alert on the unit · report draft open · window ends in 15 min"]);
    expect(techRowOf(row({ scheduledSlot: slot("2026-09-21T03:00:00Z", "2026-09-21T05:00:00Z") }), NOW, units).line).toBe("Repair · window 21 Sept, 11:00 am – 1:00 pm MYT · check in to start");
    expect(techRowOf(row({ scheduledSlot: slot("2026-09-21T02:30:00Z", "2026-09-21T03:55:00Z") }), NOW, units).line).toBe("Repair · window 21 Sept, 10:30 – 11:55 am MYT · check in to start · window ends in 10 min");
    expect(techRowOf(row({ status: "submitted", scheduledSlot: slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z) }), NOW, units).line).not.toContain("window ends");
    expect(techRowOf(row({ status: IN_PROGRESS, scheduledSlot: slot("2026-09-21T00:00:00Z", TEXT_2026_09_21T02_00_00Z) }), NOW, units).badge).toStrictEqual({ text: "Work window ended", tone: "crit" });
    expect(techRowOf(row({ status: "rework_requested" }), NOW, units).badge.text).toBe("Rework requested");
    // IR1015: once the window is over the Core API takes no answer: an unanswered or refused assignment reads as ended,
    // not as one to accept, and its job leaves the banner of new assignments
    const over = slot("2026-09-21T00:00:00Z", TEXT_2026_09_21T02_00_00Z);
    const unanswered = techRowOf(row({ assignmentAcknowledgement: "pending", scheduledSlot: over }), NOW, units);
    expect([unanswered.badge.text, unanswered.ackPending, unanswered.line]).toStrictEqual(["Work window ended", false, "Repair · window 21 Sept, 8:00 – 10:00 am MYT · ask your contractor or HQ to extend or reassign"]);
    expect(techRowOf(row({ assignmentAcknowledgement: "cant_make", scheduledSlot: over }), NOW, units).badge.text).toBe("Work window ended");
    expect(techRowOf(row({ assignmentAcknowledgement: "cant_make" }), NOW, units).badge).toStrictEqual({ text: "Can’t make it", tone: "warn" });
    for (const status of ["on_hold", "submitted", "completed"] as const) expect(techRowOf(row({ status, scheduledSlot: over }), NOW, units).badge.text).not.toBe("Work window ended");
    expect(techRow({ projection: "history", jobId: "h", type: "periodic", status: "completed", completedAt: null }, NOW, units)).toBeNull();
    // IR642: a window that ended with nobody having finished the job is shown, with who to ask; a finished or cancelled one is not
    expect(techRow({ projection: "history", jobId: "h1234567-aaaa", type: "reactive", status: "assigned", completedAt: null }, NOW, units)).toMatchObject({
      id: "h1234567-aaaa", short: "h1234567", title: "Repair", status: "ended", today: false, badge: { text: "Work window ended", tone: "crit" }, line: "Repair · ask your contractor or HQ to extend or reassign",
    });
    expect(techRow({ projection: "history", jobId: "h", type: "reactive", status: IN_PROGRESS, completedAt: null }, NOW, units)?.badge.text).toBe("Work window ended");
    expect(techRow({ projection: "history", jobId: "h", type: "reactive", status: "assigned", completedAt: "2026-09-20T01:00:00Z" }, NOW, units)).toBeNull();
    expect(techRow({ projection: "history", jobId: "h", type: "reactive", status: "cancelled", completedAt: null }, NOW, units)).toBeNull();
    expect([tabOf("all"), tabOf("x"), sortOf("dueAt"), sortOf("x")]).toStrictEqual(["all", "today", "dueAt", "severity"]);
  });

  it("fills the tiles, today's timeline and the side cards", () => {
    const rows = [
      techRowOf(row({ id: "job-a", status: IN_PROGRESS, scheduledSlot: slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z) }), NOW, units),
      techRowOf(row({ id: "job-b" }), NOW, units),
      techRowOf(row({ id: "job-c", status: "submitted", scheduledSlot: slot("2026-09-19T02:00:00Z", "2026-09-19T04:00:00Z") }), NOW, units),
    ];
    expect(kpis({ total: 2, scheduledCount: 1, inProgressCount: 1, overdueCount: 0, assignedCount: 3 }, rows)).toStrictEqual([
      { label: "Assigned units", value: 2, sub: "in your assignments" }, { label: "Not started", value: 1, sub: "job-b", tone: "warn" }, { label: "Overdue", value: 0, sub: "No overdue jobs", tone: "ok" },
    ]);
    const t = dayTimeline(rows, NOW);
    expect(t.blocks.map((b) => [b.short, b.title, b.left, b.width, b.current])).toStrictEqual([["job-a", "Bedroom AC", 20, 20, true], ["job-b", "Bedroom AC", 60, 20, false]]);
    expect(t.nowPct).toBe(37.5);
    expect(isToday(slot("2026-09-20T15:00:00Z", "2026-09-20T16:30:00Z"), NOW)).toBe(true); // 23:00–00:30 KL touches Monday
    const alerts = [
      { id: "a1", unitId: "u2", type: "sensor", severity: "warning", status: "open", causeCode: "window_open", evidenceKind: "inferred", evidenceText: "", detectedAt: "2026-09-21T01:12:00Z" },
      { id: "a2", unitId: "u1", type: "maintenance", severity: "critical", status: "acknowledged", causeCode: "unknown", evidenceKind: "inferred", evidenceText: "", detectedAt: "2026-09-20T01:00:00Z" },
      { id: "a3", unitId: "u1", type: "sensor", severity: "warning", status: "resolved", causeCode: "unknown", evidenceKind: "inferred", evidenceText: "", detectedAt: "2026-09-20T01:00:00Z" },
    ] as ApiAlert[];
    // only the units of the current assignments: u2 is readable but not assigned (UI/UX loop R49)
    expect(alertRows(alerts, units, new Map([["u1", "job-a"]]))).toStrictEqual([
      { id: "a2", title: "Filter cleaning reminder", sub: "Bedroom AC · acknowledged · 20 Sept 2026, 9:00 am MYT", severity: "critical", href: "/technician/units/u1/alerts?jobId=job-a&alertId=a2" },
    ]);
    expect(alertRows(alerts, units, new Map([["u1", "job-a"], ["u2", "job-b"]])).map((r) => r.id)).toStrictEqual(["a2", "a1"]);
    const job = (id: string, unitId: string, status: string) => ({ id, unitId, status, projection: "summary", version: 1, type: "reactive", severity: "normal", dueAt: "2026-09-21T03:45:00Z", requestedSlot: slot("2026-09-21T03:45:00Z", "2026-09-21T05:45:00Z"), scheduledSlot: null }) satisfies ApiTechJobRow;
    // the request's own words (IR907): trimmed; none for a plan's job, whose text only repeats the type
    const asked = (origin: string, symptom?: string) => techRowOf({ ...job("j9", "u1", "assigned"), origin, ...(symptom !== undefined && { symptom }) }, NOW, units).request;
    expect([asked("client_request", "  Water dripping "), asked("periodic_plan", "Scheduled periodic maintenance"), asked("hq_request")]).toStrictEqual(["Water dripping", "", ""]);
    expect([...currentJobOfUnit([job("j1", "u1", "completed"), job("j2", "u1", "assigned"), job("j3", "u2", "cancelled")])]).toStrictEqual([["u1", "j2"]]);
    expect(reportRows(rows).map((r) => [r.title, r.badge.text])).toStrictEqual([["job-a · Bedroom AC", "Draft"], ["job-c · Bedroom AC", "Submitted"]]);
  });

  it("words the overview in Malay with the windows in the display time zone (IR281)", () => {
    const later = techRowOf(row({}), NOW, units, MS);
    expect([later.badge.text, later.line]).toStrictEqual(["Kerja belum dimulakan", "Pembaikan · tetingkap 21 Sep, 3:00–5:00 PTG GMT+9 · dibuka hari ini 3:00 PTG GMT+9 (baca sahaja sehingga itu)"]);
    expect(kpis({ total: 2, scheduledCount: 0, inProgressCount: 0, overdueCount: 0, assignedCount: 2 }, [later], translator("ms")).map((k) => [k.label, k.sub])).toStrictEqual([
      ["Unit yang ditugaskan", "dalam tugasan anda"], ["Belum dimulakan", "job-1-aa"], ["Tertunggak", "Tiada kerja tertunggak"],
    ]);
    // no job waiting: the tile says so in words, as Overdue does, instead of a bare dash (UI/UX loop R124)
    expect(kpis({ total: 0, scheduledCount: 0, inProgressCount: 0, overdueCount: 0, assignedCount: 0 }, [], translator("ms"))[1]?.sub).toBe("Tiada kerja menunggu untuk dimulakan");
    expect(reportRows([techRowOf(row({ status: "submitted" }), NOW, units, MS)], translator("ms"))).toStrictEqual([{ id: "job-1-aaaa", title: "job-1-aa · Bedroom AC", sub: "menunggu semakan kualiti · baca sahaja", badge: { text: "Dihantar", tone: "primary" } }]);
  });
});
