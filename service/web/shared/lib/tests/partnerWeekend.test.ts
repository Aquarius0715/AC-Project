import { describe, expect, it } from "vitest";
import { fits } from "@ac/web/lib/partnerJobDetail";
import { heldQualifications, type ApiCapacity, type ApiMember } from "@ac/web/lib/partnerOverview";
import { candidates, weekGrid } from "@ac/web/lib/partnerSchedule";
import { memberRows, weekRows } from "@ac/web/lib/partnerTeam";

// The contractor's team on a day without working hours, and the qualifications that are over (IR1006): a visit booked on
// a Saturday is shown in the week and on the day, a visit outside the hours is not called busy, and a qualification that
// ended, has not begun or was revoked is not listed as held.

const SATURDAY = "2026-09-19";
const visit = { startAt: "2026-09-19T02:00:00Z", endAt: "2026-09-19T04:00:00Z" }; // 10:00–12:00 in Kuala Lumpur
const day = (over: Partial<ApiCapacity>): ApiCapacity => ({ membershipId: "m-a", date: SATURDAY, availableSlots: [], assignedSlots: [], availableMinutes: 0, assignedMinutes: 0, unavailability: null, ...over });
const tech = (qualifications: ApiMember["qualifications"] = []) => ({
  id: "m-a", userId: "u-a", displayName: "Aiman", role: "technician", organizationId: "org-a", employment: "external", validFrom: "2025-04-01T00:00:00Z", validUntil: null, qualifications,
});
const NOW = Date.parse("2026-09-18T01:00:00Z");
const badge = (capacity: ApiCapacity) => fits([tech()], [], visit, [{ date: SATURDAY, capacity: [capacity] }])[0]?.badge.text;

describe("a visit on a day without working hours", () => {
  it("is shown in the week of the schedule and of the team, and on the day", () => {
    const booked = day({ assignedSlots: [visit] });
    expect(weekGrid([SATURDAY], [tech()], [[booked]], new Map(), null)[0]?.cells).toStrictEqual([{ kind: "booked", text: "10:00–12:00", sub: "booked" }]);
    expect(weekRows([tech()], [[booked]])[0]?.cells).toStrictEqual([{ text: "10:00–12:00", kind: "busy" }]);
    expect(memberRows([tech()], [[booked]], 0, [], NOW)[0]?.day).toStrictEqual({ main: "10:00–12:00 assigned", sub: "—" });
  });

  it("is outside the working hours, and busy only with a booking or a day off", () => {
    expect([day({}), day({ assignedSlots: [visit] }), day({ unavailability: "sick" })].map((c) => badge(c))).toStrictEqual(["Outside working hours", "Busy at the visit", "Busy at the visit"]);
  });
});

describe("a visit on a technician's day off", () => {
  it("is shown beside the day off, as it needs another technician", () => {
    const off = day({ assignedSlots: [visit], unavailability: "annual_leave" });
    const jobs = new Map([["m-a", [{ short: "job-1", slot: visit }]]]);
    expect(weekGrid([SATURDAY], [tech()], [[off]], jobs, null)[0]?.cells).toStrictEqual([{ kind: "leave", text: "Leave", sub: "job-1 · annual leave" }]);
    expect(memberRows([tech()], [[off]], 0, [], NOW)[0]?.day).toStrictEqual({ main: "Unavailable · annual leave", sub: "10:00–12:00 assigned", tone: "warn" });
  });
});

describe("the qualifications a technician holds", () => {
  const grants = [
    { code: "demo_indoor", validFrom: "2025-01-01T00:00:00Z", validUntil: "2026-09-01T00:00:00Z" },
    { code: "demo_outdoor", validFrom: "2025-01-01T00:00:00Z", validUntil: null },
    { code: "demo_outdoor", validFrom: "2026-01-01T00:00:00Z", validUntil: "2027-01-01T00:00:00Z" },
    { code: "demo_electrical", validUntil: null, revokedAt: "2026-08-01T00:00:00Z" },
    { code: "demo_gas", validFrom: "2026-10-01T00:00:00Z" },
  ];
  it("leave out what ended, was revoked or has not begun, and name each once", () => {
    expect(heldQualifications(tech(grants), NOW)).toStrictEqual(["demo_outdoor"]);
    expect(heldQualifications(tech(grants), Date.parse("2026-09-01T00:00:00Z"))).toStrictEqual(["demo_outdoor"]); // the end is not included
    expect(heldQualifications({}, NOW)).toStrictEqual([]);
  });

  it("are the ones the assignment and the team name", () => {
    expect(candidates([tech(grants)], new Set(), [], visit, [], null)[0]?.sub).toBe("Outdoor unit work · no hours");
    expect(memberRows([tech(grants)], [], -1, [], NOW)[0]?.sub).toBe("Outdoor unit work · active since Apr 2025");
  });
});
