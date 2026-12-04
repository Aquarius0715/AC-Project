import { describe, expect, it } from "vitest";
import { adminAlertRows, testOutcome, type ApiAdminAlert } from "@ac/web/lib/adminAlerts";
import { baselineErrors, type BaselineDraft } from "@ac/web/lib/energy";
import { candidates } from "@ac/web/lib/partnerSchedule";
import type { ApiCapacity, ApiMember } from "@ac/web/lib/partnerOverview";

const visit = { startAt: "2026-09-22T02:00:00Z", endAt: "2026-09-22T04:00:00Z" };
const tech = (id: string, displayName: string): ApiMember => ({ id, displayName, userId: `u-${id}`, role: "technician", qualifications: [] });
const bookedAt = (startAt: string, endAt: string): ApiCapacity =>
  ({ membershipId: "m-a", date: "2026-09-22", availableSlots: [], assignedSlots: [{ startAt, endAt }], availableMinutes: 0, assignedMinutes: 60, unavailability: null });
const badgeWhenBooked = (startAt: string, endAt: string) => candidates([tech("m-a", "A")], new Set(), [], visit, [bookedAt(startAt, endAt)], null)[0]?.badge.text;

const alert = (id: string, over: Partial<ApiAdminAlert>): ApiAdminAlert => ({
  id, version: 1, unitId: "u1", policyId: null, type: "threshold", severity: "warning", status: "open", causeCode: "unknown", evidenceKind: "telemetry", evidenceText: "x", evidenceIds: [],
  observedAt: "2026-09-14T00:00:00Z", detectedAt: "2026-09-14T00:00:00Z", acknowledgedAt: null, resolvedAt: null, resolutionReason: null, ...over,
});
/** Whether the outcome of a test reading outside the active hours says that it meets the condition, of threshold 30. */
const isMet = (operator: "gt" | "gte" | "lt" | "lte", value: number) =>
  testOutcome({ unitId: "u1", policyId: "p", decision: "suppressed", reason: "not_due" }, { operator, metric: "indoor_temperature", threshold: 30 }, value, "AC").text.includes(" meets ");

const draft: BaselineDraft = {
  unitIds: ["u1"], from: "2026-09-01T00:00", to: "2026-09-08T00:00", method: "demo_fixed", baselineKWh: "0", boundaryId: "ac_input_electricity", boundary: "a", assumptions: "a", source: "a",
};

describe("the technicians of a visit", () => {
  it("are busy when another visit overlaps it, not when it only touches it", () => {
    expect([badgeWhenBooked("2026-09-22T03:59:00Z", "2026-09-22T05:00:00Z"), badgeWhenBooked("2026-09-22T01:00:00Z", "2026-09-22T02:01:00Z")]).toStrictEqual(["Busy at this time", "Busy at this time"]);
    expect([badgeWhenBooked("2026-09-22T04:00:00Z", "2026-09-22T05:00:00Z"), badgeWhenBooked("2026-09-22T01:00:00Z", "2026-09-22T02:00:00Z")]).toStrictEqual(["Not eligible", "Not eligible"]);
  });
  it("are listed with the eligible first, then by name", () => {
    expect(candidates([tech("1", "D"), tech("2", "A"), tech("3", "C"), tech("4", "B")], new Set(["1", "3"]), [], visit, [], null).map((c) => c.name)).toStrictEqual(["C", "D", "A", "B"]);
  });
});

describe("HQ's alerts", () => {
  it("are listed unresolved first, then the severest, then the newest", () => {
    const rows = adminAlertRows([
      alert("resolved", { status: "resolved", severity: "critical" }), alert("old", {}), alert("new", { detectedAt: "2026-09-14T01:00:00Z" }), alert("critical", { severity: "critical" }),
    ], [], [], [], Date.parse("2026-09-14T02:00:00Z"));
    expect(rows.map((r) => r.id)).toStrictEqual(["critical", "new", "old", "resolved"]);
  });
  it("say of a test reading whether it meets the condition, also at the threshold", () => {
    expect([30, 30.1].map((v) => isMet("gt", v))).toStrictEqual([false, true]);
    expect([29.9, 30].map((v) => isMet("gte", v))).toStrictEqual([false, true]);
    expect([30, 29.9].map((v) => isMet("lt", v))).toStrictEqual([false, true]);
    expect([30.1, 30].map((v) => isMet("lte", v))).toStrictEqual([false, true]);
  });
});

describe("a baseline", () => {
  it("takes 0 kWh and 366 days, and texts up to their limit, an emoji being one character", () => {
    expect(baselineErrors(draft)).toStrictEqual({});
    expect(baselineErrors({ ...draft, from: "2025-09-01T00:00", to: "2026-09-02T00:00", boundary: "🙂".repeat(500), assumptions: "🙂".repeat(2000), source: "🙂".repeat(500) })).toStrictEqual({});
  });
  it("refuses more", () => {
    const over = baselineErrors({ ...draft, unitIds: Array.from({ length: 101 }, String), from: "2025-09-01T00:00", to: "2026-09-02T00:01", baselineKWh: " ", boundary: "a".repeat(501), assumptions: "a".repeat(2001), source: "a".repeat(501) });
    expect(Object.keys(over).toSorted((a, b) => a.localeCompare(b))).toStrictEqual(["assumptions", "baselineKWh", "boundary", "period", "source", "unitIds"]);
  });
});
