import { describe, expect, it } from "vitest";
import { actions, bucket, expiringGrants, firstSlot, kpis, onTeam, period, timeline, until, type ApiCapacity, type ApiMember, type PartnerJob } from "@ac/web/lib/partnerOverview";
import { profileErrors, rateCardErrors } from "@ac/web/lib/adminContractors";
import { campaignErrors, capabilityDraft, capabilityErrors, waveStates } from "@ac/web/lib/devices";

// The edges the mutation tests found unchecked (IR983, IR996): which job a contractor's overview names first, the last
// moment that counts, and the first and last value a form takes.

const NOW = Date.parse("2026-09-21T01:30:00Z"); // Mon 09:30 in Kuala Lumpur
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const slot = (from: number, to: number) => ({ startAt: at(from), endAt: at(to) });
const job = (id: string, status: string, over: Partial<PartnerJob> = {}): PartnerJob => ({ id, short: id, status, type: "reactive", unit: null, address: null, slot: null, dueAt: null, offerExpiresAt: null, assignmentId: null, technicianId: "m-a", ...over });
const names = new Map([["m-a", "Aina"], ["m-b", "Budi"]]);
const tiles = (jobs: PartnerJob[], over: Partial<{ offerCount: number; activeCount: number; reviewCount: number; overdueCount: number }> = {}) => kpis({ offerCount: 0, activeCount: 2, reviewCount: 0, overdueCount: 0, ...over }, jobs, NOW, names).map((x) => x.sub);
const member = (id: string, over: Partial<ApiMember> = {}): ApiMember => ({ id, userId: id, displayName: names.get(id) ?? id, role: "technician", ...over });
const until30 = (validUntil: string) => expiringGrants([member("m-a", { qualifications: [{ code: "demo_indoor", validUntil }] })], NOW) !== null;
const line = (workType: string, over: Partial<{ amount: string; note: string }> = {}) => ({ workType, amount: "10", note: "", ...over });
const card = (lines: ReturnType<typeof line>[], effectiveFrom = at(1)) => rateCardErrors({ effectiveFrom, lines }, NOW);
const areas = (serviceAreas: string[]) => profileErrors({ registrationNo: "R", serviceAreas: serviceAreas.join(","), contactEmail: "ops@example.com" }).serviceAreas;
const capacityOf = (membershipId: string, assignedSlots: ApiCapacity["assignedSlots"]): ApiCapacity => ({ date: "2026-09-21", availableSlots: [], availableMinutes: 0, assignedMinutes: 0, unavailability: null, membershipId, assignedSlots });
const many = (n: number) => Array.from({ length: n }, (_, i) => `Area ${String(i)}`);
const control = (over: Partial<ReturnType<typeof capabilityDraft>>) => capabilityErrors({ ...capabilityDraft(), control: false, modeControl: false, fanControl: false, temperatureOn: false, ...over }, false).control;
const campaign = (over: { autoPause?: string; startAt?: string }) => campaignErrors({ modelId: "m", targetVersion: "2", deviceIds: ["d"], waves: "100", startLocal: "01:00", endLocal: "05:00", autoPause: "1", startAt: "2026-09-22T09:30", ...over }, new Date(NOW));
const waveOf20 = (succeeded: number) => waveStates({
  waves: [{ label: "Wave 1 · 100 %", percent: 100 }], state: "running",
  results: Array.from({ length: 20 }, (_, n) => ({ deviceId: String(n), waveIndex: 0, status: n < succeeded ? "succeeded" : "pending", reasonKey: null, at: null })),
});

describe("the contractor's overview", () => {
  it("names the job on site first, else the next one that has not ended", () => {
    const over = job("past", "assigned", { slot: slot(-120, 0) }), next = job("next", "assigned", { slot: slot(60, 120) }), later = job("later", "assigned", { slot: slot(300, 360), technicianId: "m-b" });
    expect(tiles([later, over, next])[2]).toMatch(/^Aina starts /);
    expect(tiles([next, job("site", "in_progress", { slot: slot(-30, 30), technicianId: "m-b" })])[2]).toMatch(/^Budi on site from /);
    expect([tiles([over])[2], tiles([], { activeCount: 0 })[2]]).toStrictEqual(["—", "No jobs in progress or scheduled"]);
  });

  it("names the offer that expires first, and lists the offers in that order", () => {
    const offers = [job("late", "offered", { offerExpiresAt: at(600) }), job("soon", "offered", { offerExpiresAt: at(45) })];
    expect(tiles(offers)[0]).toBe("soon · expires in 45 min");
    expect(actions(offers, NOW, names).map((r) => r.title)).toStrictEqual(["soon · Repair", "late · Repair"]);
  });

  it("counts a visit as overdue from the moment its window ends", () => {
    expect([bucket(job("a", "assigned", { slot: slot(-60, 0) }), NOW), bucket(job("b", "assigned", { slot: slot(-60, 1) }), NOW)]).toStrictEqual(["overdue", "active"]);
    expect([until(at(0), NOW), until(at(59), NOW), until(at(60), NOW), until(at(24 * 60), NOW)]).toStrictEqual(["ended", "59 min", "1 h", "1 d"]);
  });

  it("takes the earliest of an offer's times", () => {
    expect([firstSlot([slot(90, 120), slot(10, 20), slot(50, 60)]), firstSlot([])]).toStrictEqual([slot(10, 20), null]);
  });

  it("takes a period of up to 366 days, and else shows this week", () => {
    const week = { from: "2026-09-21", to: "2026-09-27", label: "This week" };
    expect(period(at(0), "2026-01-01", "2027-01-01")).toMatchObject({ from: "2026-01-01", to: "2027-01-01", label: "Period" });
    expect([period(at(0), "2026-01-01", "2027-01-02"), period(at(0), "2026-13-45", "2026-12-31"), period(at(0), "2026-09-22", "2026-09-21"), period(at(0), "2026-09-01")].map(({ from, to, label }) => ({ from, to, label }))).toStrictEqual([week, week, week, week]);
    expect(period(at(0), "2026-01-01", "2027-01-01").days).toHaveLength(31);
    expect(period(at(0), "2026-09-21", "2026-09-28").label).toBe("Period"); // a day more than this week
  });

  it("warns of a qualification from 30 days before its end until it ends", () => {
    expect([until30(at(30 * 24 * 60)), until30(at(30 * 24 * 60 + 1)), until30(at(1)), until30(at(0))]).toStrictEqual([true, false, true, false]);
  });

  it("takes a technician off the team from the moment the access ends", () => {
    expect(onTeam([member("m-a", { validUntil: at(0) }), member("m-b", { validUntil: at(1) }), member("m-c", { role: "contractor" }), member("m-d", { revokedAt: at(-1) })], NOW).map((m) => m.id)).toStrictEqual(["m-b"]);
  });

  it("lists those with work by their first visit, then the free ones; work outside the day's hours is no work", () => {
    const rows = timeline([capacityOf("m-a", [slot(120, 180)]), capacityOf("m-b", [slot(0, 60)]), capacityOf("m-c", [slot(12 * 60, 13 * 60)])], [member("m-c"), member("m-a"), member("m-b")], "2026-09-21");
    expect(rows.map((r) => [r.id, r.blocks.length])).toStrictEqual([["m-b", 1], ["m-a", 1], ["m-c", 0]]);
  });
});

describe("HQ's contractor forms", () => {
  it("takes 1 to 4 rate lines, each work type once, from a future time", () => {
    const lines = ["periodic_inspection", "repair_base", "emergency", "rework_deduction"].map((w) => line(w));
    expect([card(lines), card([]).lines, card([...lines, line("other")]).lines, card([line("emergency"), line("emergency")]).lines]).toStrictEqual([{}, "1–4 lines.", "1–4 lines.", "Each work type once."]);
    expect([card(lines, at(0)).effectiveFrom, card([line("emergency", { note: "x".repeat(200) })]).lines, card([line("emergency", { note: "x".repeat(201) })]).lines]).toStrictEqual(["Effective from a future date.", undefined, "Notes up to 200 characters."]);
  });

  it("takes 1 to 20 different service areas of up to 80 characters", () => {
    const refused = "1–20 different areas, comma-separated.";
    expect([areas(many(20)), areas(["x".repeat(80)]), areas(many(21)), areas(["x".repeat(81)]), areas([]), areas(["KL", "kl"])]).toStrictEqual([undefined, undefined, refused, refused, refused, refused]);
  });
});

describe("HQ's device forms", () => {
  it("needs power control for any other control", () => {
    const refused = "Mode, fan or temperature control needs power control";
    expect([control({}), control({ modeControl: true }), control({ fanControl: true }), control({ temperatureOn: true }), control({ temperatureOn: true, control: true })]).toStrictEqual([undefined, refused, refused, refused, undefined]);
  });

  it("finishes a wave at 95 % of its devices", () => {
    expect([waveOf20(19), waveOf20(18)]).toStrictEqual([["done"], ["running"]]);
  });

  it("pauses a campaign by itself at 1 to 50 %, and starts it 24 hours ahead at the earliest", () => {
    expect([campaign({}), campaign({ autoPause: "50" }), campaign({ autoPause: "0" }), campaign({ startAt: "2026-09-22T09:29" })]).toStrictEqual([{}, {}, { autoPause: "1–50 %" }, { startAt: "At least 24 hours ahead" }]);
  });
});
