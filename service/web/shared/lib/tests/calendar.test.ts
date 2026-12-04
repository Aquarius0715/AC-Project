import { describe, expect, it } from "vitest";
import { dayRanges, periodRange, previousMonth } from "@ac/web/lib/clientEnergy";
import { previousRange } from "@ac/web/lib/customerOverview";
import { nextMonthStart } from "@ac/web/lib/adminContractors";
import { nextDay, tomorrowIn } from "@ac/web/lib/adminJobs";
import { period, weekOf } from "@ac/web/lib/partnerOverview";
import { byText } from "@ac/web/lib/order";
import { relativeTime, zonedInstant, zonedParts, EN } from "@ac/web/lib/i18n";

// the calendar's edges in Kuala Lumpur (UTC+8): midnight and its first minute, the ends of a month, a year and February, a
// leap day, and the UTC midnight in the KL morning (IR986)
const EDGES = [
  "2026-09-14T15:59:59.999Z", "2026-09-14T16:00:00.000Z", "2026-09-14T16:00:59.000Z", "2026-09-14T16:01:00.000Z",
  "2026-09-30T15:59:00.000Z", "2026-09-30T16:00:30.000Z", "2026-12-31T15:59:30.000Z", "2026-12-31T16:00:00.000Z", "2026-12-31T23:59:59.000Z",
  "2027-01-01T00:00:00.000Z", "2027-02-28T15:59:00.000Z", "2027-02-28T16:00:00.000Z", "2028-02-28T16:00:00.000Z", "2028-02-29T16:00:10.000Z",
];
const DAY = 86_400_000;
const kl = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000).toISOString();

describe.each(EDGES)("at %s", (at) => {
  const now = new Date(at);

  it.each(["today", "7d", "30d"] as const)("the period %s is whole KL days up to this minute, and never empty", (kind) => {
    const p = periodRange(kind, now);
    expect(p.error).toBeUndefined();
    expect(Date.parse(p.to)).toBeGreaterThan(Date.parse(p.from));
    expect(Date.parse(p.to) - now.getTime()).toBeLessThanOrEqual(60_000);
    expect(kl(p.from).slice(11)).toBe("00:00:00.000Z");
    const before = previousRange(kind, p);
    expect(Date.parse(before.to) - Date.parse(before.from)).toBe(Date.parse(p.to) - Date.parse(p.from));
    // the days cover the period without a gap or an overlap
    const days = dayRanges(p.from, p.to);
    expect([days[0]?.from, days.at(-1)?.to]).toStrictEqual([p.from, p.to]);
    expect(days.slice(1).map((d) => d.from)).toStrictEqual(days.slice(0, -1).map((d) => d.to));
    expect(days).toHaveLength(new Map([["today", 1], ["7d", 7], ["30d", 30]]).get(kind) ?? 0);
  });

  it("the partner's week is Monday to Sunday and holds today", () => {
    const today = kl(at).slice(0, 10), week = weekOf(at), p = period(at);
    expect([new Date(week.from).getUTCDay(), new Date(week.to).getUTCDay()]).toStrictEqual([1, 0]);
    expect([week.from, today, week.to].toSorted(byText)).toStrictEqual([week.from, today, week.to]);
    expect(Date.parse(p.fromAt) <= now.getTime() && now.getTime() < Date.parse(p.toAt)).toBe(true);
    expect(p.days).toHaveLength(7);
  });

  it("tomorrow, next month and last month are the calendar's", () => {
    const today = kl(at).slice(0, 10), next = tomorrowIn(now.getTime(), "Asia/Kuala_Lumpur");
    expect(Date.parse(next) - Date.parse(today)).toBe(DAY);
    expect(nextDay(today)).toBe(next);
    const start = kl(nextMonthStart(now.getTime()));
    expect(start.slice(7)).toBe("-01T00:00:00.000Z");
    expect(Date.parse(start) - Date.parse(kl(at))).toBeGreaterThan(0);
    expect(Date.parse(start) - Date.parse(kl(at))).toBeLessThanOrEqual(31 * DAY);
    expect(Date.parse(`${today.slice(0, 7)}-01`) - DAY).toBe(Date.parse(`${previousMonth(now)}-01`) + (new Date(Date.parse(`${today.slice(0, 7)}-01`) - DAY).getUTCDate() - 1) * DAY);
  });

  it("a time typed in a form is the same time when it is shown again", () => {
    for (const zone of ["Asia/Kuala_Lumpur", "Asia/Jakarta", "Asia/Tokyo", "UTC", "America/St_Johns"]) {
      const { date, time } = zonedParts(at, zone);
      expect(zonedParts(zonedInstant(date, time, zone), zone)).toStrictEqual({ date, time });
    }
    expect(relativeTime(at, now.getTime(), EN)).toMatch(/^today /);
    expect(relativeTime(new Date(now.getTime() - DAY).toISOString(), now.getTime(), EN)).toMatch(/^yesterday /);
  });
});
