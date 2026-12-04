import { describe, expect, it } from "vitest";
import {
  expiringGrants, onTeam, OVERVIEW_ROWS,
  actions, activity, bucket, capacity, kpis, partnerJob, period, progress, shift, timeline, timelinePct, until, weekOf,
  type ApiCapacity, type ApiMember, type ApiPartnerJob, type PartnerJob,
} from "@ac/web/lib/partnerOverview";
import { i18nOf } from "@ac/web/lib/i18n";
import { must } from "./must";

const TEXT_2026_09_21T17_00_00Z = "2026-09-21T17:00:00Z";
const TEXT_2026_09_21T02_00_00Z = "2026-09-21T02:00:00Z";
const TEXT_2026_09_21T04_00_00Z = "2026-09-21T04:00:00Z";
const TECH_EXTERNAL_A = "tech-external-a";
const TECHNICIAN = "technician";
const TECH_EXTERNAL_A2 = "tech-external-a2";
const TEXT_2026_09_21 = "2026-09-21";
const TEXT_2026_09_27 = "2026-09-27";
const UNASSIGNED = "unassigned";
const TEXT_2026_09_21T01_00_00Z = "2026-09-21T01:00:00Z";

const NOW = "2026-09-21T01:30:00Z"; // Mon 09:30 in Kuala Lumpur
const now = Date.parse(NOW);
const slot = (s: string, e: string) => ({ startAt: s, endAt: e });
const offer = (id: string, status: "offered" | "accepted"): ApiPartnerJob => ({ projection: "offer", jobId: id, jobVersion: 2, offerId: `o-${id}`, type: "reactive", siteAddress: "Jalan 1, KL", requestedSlot: slot("2026-09-22T01:00:00Z", "2026-09-22T03:00:00Z"), dueAt: "2026-09-24T10:00:00Z", offerExpiresAt: TEXT_2026_09_21T17_00_00Z, candidateSlots: [slot("2026-09-22T01:00:00Z", "2026-09-22T03:00:00Z")], status });
const summary = (id: string, status: string, over: Partial<Extract<ApiPartnerJob, { projection: "summary" }>> = {}): ApiPartnerJob => ({ projection: "summary", id, eventSummary: { count: 0, customerVisible: 0, notes: 0, latest: null }, version: 3, unitId: `u-${id}`, type: "periodic", status, dueAt: "2026-09-25T00:00:00Z", requestedSlot: slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z), scheduledSlot: null, assignmentId: null, displayStatus: status, technicianMembershipId: null, ...over });
const members: ApiMember[] = [
  { id: "m-a", userId: "user-a", displayName: TECH_EXTERNAL_A, role: TECHNICIAN, qualifications: [{ code: "demo_refrigerant", revokedAt: null }] },
  { id: "m-b", userId: "user-b", displayName: TECH_EXTERNAL_A2, role: TECHNICIAN, qualifications: [] },
  { id: "m-c", userId: "user-c", displayName: "coordinator", role: "contractor" },
];
const names = new Map(members.map((m) => [m.id, m.displayName]));

function fixture(): PartnerJob[] {
  const units = new Map([["u-p05", "Server room AC"], ["u-p07", "Server room AC"], ["u-ca", "Bedroom AC"], ["u-p02", "Rooftop unit"]]);
  const rows: ApiPartnerJob[] = [
    offer("p09", "offered"), offer("x01", "accepted"),
    summary("p02", "accepted"),
    summary("p07", "assigned", { assignmentId: "as-7", technicianMembershipId: "m-a", scheduledSlot: slot("2026-09-20T01:00:00Z", "2026-09-20T09:00:00Z") }),
    summary("ca", "in_progress", { assignmentId: "as-ca", technicianMembershipId: "m-a", scheduledSlot: slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z) }),
    summary("p05", "submitted", { assignmentId: "as-5", technicianMembershipId: "m-a", scheduledSlot: slot("2026-09-19T01:00:00Z", "2026-09-19T03:00:00Z") }),
    summary("c1", "completed"), summary("z1", "cancelled"),
    { projection: "history", jobId: "h1", type: "reactive", status: "completed", completedAt: "2026-09-10T00:00:00Z", asOf: "2026-09-20T16:00:00Z", ownDecisionEvents: [] },
  ];
  return rows.map((j) => partnerJob(j, units));
}

const day = (id: string, assignedMinutes: number): ApiCapacity => ({ membershipId: id, date: TEXT_2026_09_21, availableSlots: [], assignedSlots: assignedMinutes ? [slot("2026-09-21T06:00:00Z", "2026-09-21T08:00:00Z")] : [], availableMinutes: 480, unavailability: id === "m-f" ? "annual_leave" : null, assignedMinutes });

const ends = (id: string, offerExpiresAt: string): PartnerJob => ({ ...partnerJob(offer(id, "offered"), new Map()), offerExpiresAt });
const visit = (id: string, from: string, to: string) => partnerJob(summary(id, "assigned", { assignmentId: `as-${id}`, technicianMembershipId: "m-a", scheduledSlot: slot(from, to) }), new Map());

describe("partner overview", () => {
  it("defaults to the KL week and accepts a URL period up to 366 days", () => {
    expect(weekOf(NOW)).toStrictEqual({ from: TEXT_2026_09_21, to: TEXT_2026_09_27 });
    expect(weekOf("2026-09-20T16:30:00Z")).toStrictEqual({ from: TEXT_2026_09_21, to: TEXT_2026_09_27 }); // Mon 00:30 KL
    const p = period(NOW);
    expect(p).toMatchObject({ from: TEXT_2026_09_21, to: TEXT_2026_09_27, fromAt: "2026-09-20T16:00:00.000Z", toAt: "2026-09-27T16:00:00.000Z", label: "This week" });
    expect(p.days).toHaveLength(7);
    expect(period(NOW, "2026-09-14", "2026-09-20").label).toBe("Last week");
    const nextWeek = shift(weekOf(NOW), 7);
    expect(period(NOW, nextWeek.from, nextWeek.to).label).toBe("Next week");
    expect(period(NOW, TEXT_2026_09_27, TEXT_2026_09_21).from).toBe(TEXT_2026_09_21); // reversed → this week
    expect(period(NOW, "2025-01-01", TEXT_2026_09_27).from).toBe(TEXT_2026_09_21); // longer than 366 days → this week
  });

  it("buckets jobs, with ended work windows overdue (IR89)", () => {
    const j = fixture();
    expect(j.map((x) => bucket(x, now))).toStrictEqual(["offered", UNASSIGNED, UNASSIGNED, "overdue", "active", "review", "completed", "other", "completed"]);
    expect(progress(j, now)).toStrictEqual({ counts: { offered: 1, unassigned: 2, active: 1, overdue: 1, review: 1, completed: 2 }, total: 8, completedPct: 25 });
    expect(until(TEXT_2026_09_21T17_00_00Z, now)).toBe("15 h");
    expect(until("2026-09-24T17:00:00Z", now)).toBe("3 d 15 h");
    expect(until(TEXT_2026_09_21T01_00_00Z, now)).toBe("ended");
  });

  it("leaves out an open job whose delegation ended, as the KPI does (UI/UX loop R43)", () => {
    const ended = partnerJob({ projection: "history", jobId: "h2", type: "preventive", status: "in_progress", completedAt: null, asOf: "2026-09-20T16:00:00Z", ownDecisionEvents: [] }, new Map());
    expect(bucket(ended, now)).toBe("other");
    expect(progress([ended], now).total).toBe(0);
  });

  it("builds the KPI tiles from the summary counts and the list", () => {
    const tiles = kpis({ offerCount: 1, activeCount: 5, reviewCount: 1, overdueCount: 1 }, fixture(), now, names, { from: TEXT_2026_09_21, to: TEXT_2026_09_27 });
    expect(tiles.map((t) => [t.label, t.value, t.sub, t.href])).toStrictEqual([
      ["Offers to answer", 1, "p09 · expires in 15 h", "/partner/jobs?tab=offered&from=2026-09-21&to=2026-09-27"],
      ["Awaiting assignment", 2, "Accepted, no technician yet", "/partner/schedule"],
      ["In progress / scheduled", 3, "tech-external-a on site from today 10:00 am MYT", "/partner/jobs?tab=active&from=2026-09-21&to=2026-09-27"],
      ["Reports to review", 1, "p05 · Server room AC · awaiting review", "/partner/jobs/p05/review"],
      ["Overdue", 1, "Past the due date or the work window", "/partner/jobs?tab=active&from=2026-09-21&to=2026-09-27"],
    ]);
    expect(tiles[1]?.tone).toBe("warn");
    expect(tiles[4]?.tone).toBe("crit");
    const empty = kpis({ offerCount: 0, activeCount: 0, reviewCount: 0, overdueCount: 0 }, [], now, names);
    expect(empty.map((t) => t.sub)).toStrictEqual(["No open offers", "No jobs waiting for a technician", "No jobs in progress or scheduled", "No reports to review", "No overdue jobs"]);
    expect(empty.every((t) => !t.tone)).toBe(true);
  });

  it("names the offer that ends first and the visit that comes next", () => {
    const jobs = [
      ends("late", "2026-09-23T01:30:00Z"), ends("soon", "2026-09-21T04:30:00Z"),
      visit("v2", "2026-09-21T06:00:00Z", "2026-09-21T08:00:00Z"), visit("v1", TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z), visit("v0", "2026-09-20T01:00:00Z", NOW),
    ];
    const tiles = kpis({ offerCount: 2, activeCount: 3, reviewCount: 0, overdueCount: 0 }, jobs, now, names);
    expect([tiles[0]?.sub, tiles[2]?.sub]).toStrictEqual(["soon · expires in 3 h", "tech-external-a starts today 10:00 am MYT"]); // v0 has just ended
    expect(actions(jobs, now, names).filter((a) => a.kind === "offer").map((a) => a.href)).toStrictEqual(["/partner/jobs/soon", "/partner/jobs/late"]);
  });

  it("lists what needs the company's action in order", () => {
    expect(actions(fixture(), now, names).map((r) => [r.kind, r.title, r.button, r.href])).toStrictEqual([
      ["offer", "p09 · Jalan 1, KL", "Respond", "/partner/jobs/p09"],
      ["overdue", "p07 · Server room AC", "Reassign", "/partner/schedule?jobId=p07"],
      ["review", "p05 · Server room AC", "Review", "/partner/jobs/p05/review"],
      [UNASSIGNED, "x01 · Jalan 1, KL", "Assign", "/partner/schedule?jobId=x01"],
      [UNASSIGNED, "p02 · Rooftop unit", "Assign", "/partner/schedule?jobId=p02"],
    ]);
    const overdue = must(actions(fixture(), now, names)[1]);
    expect(overdue.detail).toBe("Work window ended 20 Sept 2026, 5:00 pm MYT · tech-external-a"); // IR44
  });

  it("draws today's timeline and the week's capacity per technician", () => {
    const today: ApiCapacity[] = [{ membershipId: "m-a", date: TEXT_2026_09_21, availableSlots: [], assignedSlots: [slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z)], availableMinutes: 480, assignedMinutes: 120, unavailability: null }];
    expect(timelinePct("2026-09-21T00:00:00Z", TEXT_2026_09_21)).toBe(0);
    expect(timelinePct("2026-09-21T05:00:00Z", TEXT_2026_09_21)).toBe(50);
    const rows = timeline(today, members, TEXT_2026_09_21);
    expect(rows).toStrictEqual([
      { id: "m-a", name: TECH_EXTERNAL_A, sub: "refrigerant", blocks: [{ left: 20, width: 20, text: "10:00–12:00" }], off: null },
      { id: "m-b", name: TECH_EXTERNAL_A2, sub: "Technician", blocks: [], off: null },
    ]);
    const week = capacity([today, [{ ...must(today[0]), date: "2026-09-22", assignedMinutes: 480 }, { membershipId: "m-b", date: "2026-09-22", availableSlots: [], assignedSlots: [], availableMinutes: null, assignedMinutes: 0, unavailability: "leave" }]], members);
    expect(week).toStrictEqual([
      { id: "m-a", name: TECH_EXTERNAL_A, text: "10 h / 16 h · 63%", pct: 63 },
      { id: "m-b", name: TECH_EXTERNAL_A2, text: "0 h / — · —", pct: null },
    ]);
  });

  it("keeps the overview's technicians to the team that can work, busiest first (IR575)", () => {
    const later = Date.parse(TEXT_2026_09_21T01_00_00Z);
    const team: ApiMember[] = [
      ...members,
      { id: "m-r", userId: "user-r", displayName: "revoked", role: TECHNICIAN, revokedAt: "2026-09-20T00:00:00Z" },
      { id: "m-e", userId: "user-e", displayName: "ended", role: TECHNICIAN, validUntil: "2026-09-21T00:00:00Z" },
      { id: "m-f", userId: "user-f", displayName: "until next month", role: TECHNICIAN, validUntil: "2026-10-21T00:00:00Z" },
    ];
    expect(onTeam(team, later).map((m) => m.id)).toStrictEqual(["m-a", "m-b", "m-f"]); // no coordinator, no revoked or ended access
    const crew = onTeam(team, later);
    expect(capacity([[day("m-a", 0), day("m-b", 120), day("m-f", 0)]], crew).map((r) => r.id)).toStrictEqual(["m-b", "m-a", "m-f"]); // most assigned first, then by name
    expect(timeline([day("m-a", 0), day("m-b", 120), day("m-f", 0)], crew, TEXT_2026_09_21).map((r) => r.id)).toStrictEqual(["m-b", "m-f", "m-a"]); // work, then away, then free
    expect(OVERVIEW_ROWS).toBe(8);
  });

  it("shows the latest job events with the member who acted", () => {
    const jobs = new Map(fixture().map((j) => [j.id, j]));
    const rows = activity([
      { id: "e1", jobId: "p05", actorUserId: "user-a", action: "job.submitted", occurredAt: "2026-09-20T10:10:00Z" },
      { id: "e2", jobId: "p09", actorUserId: null, action: "job.offered", occurredAt: "2026-09-20T03:00:00Z" },
      { id: "e3", jobId: "ca", actorUserId: "user-a", action: "job.checked_in", occurredAt: "2026-09-21T01:05:00Z" },
      { id: "e4", jobId: "zz-unknown-job", actorUserId: "someone", action: "custom.thing", occurredAt: "2026-09-19T00:00:00Z" },
    ], jobs, members, now, 3);
    expect(rows.map((r) => [r.time, r.text, r.href])).toStrictEqual([
      ["today 9:05 am MYT", "Checked in on site — ca · Bedroom AC (tech-external-a)", "/partner/history?jobId=ca"],
      ["yesterday 6:10 pm MYT", "Report submitted — p05 · Server room AC (tech-external-a)", "/partner/history?jobId=p05"],
      ["yesterday 11:00 am MYT", "Offer received from HQ — p09 · Jalan 1, KL", "/partner/history?jobId=p09"],
    ]);
  });

  it("speaks the display language, with instants in its time zone and the timeline in Kuala Lumpur hours (IR270)", () => {
    const i = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
    expect([until(TEXT_2026_09_21T17_00_00Z, now, i.t), until("2026-09-24T17:00:00Z", now, i.t), until("2026-09-23T01:30:00Z", now, i.t), until(TEXT_2026_09_21T01_00_00Z, now, i.t), until("2026-09-21T01:50:00Z", now, i.t)])
      .toStrictEqual(["15 j", "3 hari 15 j", "2 hari", "tamat", "20 min"]);
    const tiles = kpis({ offerCount: 1, activeCount: 5, reviewCount: 1, overdueCount: 1 }, fixture(), now, names, undefined, i);
    expect(tiles.map((t) => [t.label, t.sub, t.link])).toStrictEqual([
      ["Tawaran untuk dijawab", "p09 · tamat dalam 15 j", "Buka tawaran"], ["Menunggu penugasan", "Diterima, belum ada juruteknik", "Tugaskan"],
      ["Sedang berjalan / dijadualkan", "tech-external-a di tapak sejak hari ini 11:00 PG GMT+9", "Lihat kerja"], ["Laporan untuk disemak", "p05 · Server room AC · menunggu semakan", "Semak"],
      ["Tertunggak", "Melepasi tarikh akhir atau tetingkap kerja", "Lihat"],
    ]);
    expect(actions(fixture(), now, names, i).slice(0, 2).map((r) => [r.badge, r.detail, r.button])).toStrictEqual([
      ["Tawaran", "Jawab sebelum 22 Sep 2026, 2:00 PG GMT+9 (15 j lagi)", "Jawab"], ["Tertunggak", "Tetingkap kerja tamat 20 Sep 2026, 6:00 PTG GMT+9 · tech-external-a", "Tugaskan semula"],
    ]);
    const today: ApiCapacity[] = [{ membershipId: "m-a", date: TEXT_2026_09_21, availableSlots: [], assignedSlots: [slot(TEXT_2026_09_21T02_00_00Z, TEXT_2026_09_21T04_00_00Z)], availableMinutes: 480, assignedMinutes: 120, unavailability: null }];
    expect(timeline(today, members, TEXT_2026_09_21, i.t).map((r) => [r.sub, r.blocks.map((b) => b.text)])).toStrictEqual([["refrigerant", ["10:00–12:00"]], ["Juruteknik", []]]); // Kuala Lumpur hours, like the axis
    expect(capacity([today], members, i.t).map((r) => r.text)).toStrictEqual(["2 j / 8 j · 25%", "0 j / — · —"]);
    const rows = activity([{ id: "e2", jobId: "p09", actorUserId: null, action: "job.offered", occurredAt: "2026-09-20T03:00:00Z" }], new Map(fixture().map((j) => [j.id, j])), members, now, 6, i);
    expect(rows.map((r) => [r.time, r.text])).toStrictEqual([["semalam 12:00 PTG GMT+9", "Tawaran diterima daripada HQ — p09 · Jalan 1, KL"]]);
  });
});

const soonNow = Date.parse("2026-09-21T01:00:00Z");
const teamTech = (id: string, qualifications: { code: string; validUntil?: string | null; revokedAt?: string | null }[], over = {}) => ({ id, userId: `u-${id}`, displayName: id, role: "technician", qualifications, ...over });

describe("qualifications ending soon (IR902)", () => {
  it("counts the active technicians' grants ending within 30 days, the first one named", () => {
    const one = expiringGrants([teamTech("tech-a", [{ code: "indoor", validUntil: "2026-10-01T00:00:00Z" }, { code: "outdoor", validUntil: "2026-12-31T00:00:00Z" }])], soonNow);
    expect(one?.text).toBe("1 qualification ends within 30 days (tech-a, 1 Oct 2026) — upload its renewal before then: a technician without it cannot be assigned.");
    const team = [
      teamTech("tech-a", [{ code: "indoor", validUntil: "2026-10-05T00:00:00Z" }, { code: "electrical", validUntil: "2026-09-30T16:00:00Z" }]),
      teamTech("tech-b", [{ code: "indoor", validUntil: "2026-10-02T00:00:00Z", revokedAt: "2026-09-01T00:00:00Z" }, { code: "outdoor", validUntil: "2026-09-20T00:00:00Z" }]), // revoked, already over
      teamTech("tech-c", [{ code: "indoor", validUntil: "2026-10-02T00:00:00Z" }], { revokedAt: "2026-09-10T00:00:00Z" }), // no longer on the team
    ];
    expect(expiringGrants(team, soonNow)?.text).toBe("2 qualifications end within 30 days (the first 1 Oct 2026) — upload the renewals before then: a technician without them cannot be assigned.");
    expect(expiringGrants([teamTech("tech-a", [{ code: "indoor", validUntil: null }, { code: "outdoor", validUntil: "2026-12-31T00:00:00Z" }])], soonNow)).toBeNull();
    expect(expiringGrants([teamTech("tech-a", [{ code: "indoor", validUntil: "2026-10-01T00:00:00Z" }])], soonNow, i18nOf({ locale: "ja", timeZone: "Asia/Kuala_Lumpur" }))?.text).toMatch(/^30 日以内に切れる資格が 1 件あります/);
  });
});
