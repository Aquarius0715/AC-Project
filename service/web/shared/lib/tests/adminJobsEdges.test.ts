import { describe, expect, it } from "vitest";
import { assigneeGroups, controls, contractorNames, costLineOf, costTotals, filtersOf, jobRequestErrors, periodOfQuery, preferredRows, stepper, type ApiHqJob } from "@ac/web/lib/adminJobs";
import { policyErrors, policyForm } from "@ac/web/lib/customerPolicies";
import { contactError } from "@ac/web/lib/customerMaintenance";

// The edges of HQ's job rules that the mutation tests found unchecked (IR983, IR996): the last moment that counts, the
// first and last length allowed, and what is shown when there is nothing.

const NOW = Date.parse("2026-09-21T01:30:00Z"); // Mon 09:30 in Kuala Lumpur
const slot = (startAt: string, endAt: string) => ({ startAt, endAt });
const request = (over: { symptom?: string; contactWindow?: string; slots?: { startAt: string; endAt: string }[] }) => jobRequestErrors({ unitId: "u1", symptom: "Water dripping", slots: [], ...over }, NOW);
const preferred = (slots: ReturnType<typeof slot>[]): Pick<ApiHqJob, "preferredSlots" | "planId" | "occurrenceAt" | "requestedSlot"> => ({ preferredSlots: slots, planId: null, occurrenceAt: null, requestedSlot: slot("", "") });
const cost = (description: string, amount = "1") => costLineOf({ kind: "estimate", visibility: "internal", currency: "MYR", description, amount }).error;
const named = (name: string) => policyErrors({ ...policyForm(), name }).name;
const timed = (startAt: string, endAt: string) => request({ slots: [slot(startAt, endAt)] }).slot0;
const line = (currency: "MYR" | "USD") => ({ kind: "actual", description: "x", visibility: "internal", amountMinor: 100, currency }) as const;
const member = (id: string, displayName: string, validUntil: string | null) => ({ organizationId: "o", id, displayName, validUntil });

describe("the list's filters", () => {
  it("takes a period only when both ends are valid and in order", () => {
    const from = "2026-09-01T00:00:00.000Z", to = "2026-09-08T00:00:00.000Z";
    expect(periodOfQuery({ from, to })).toStrictEqual({ from, to });
    expect([periodOfQuery({ from: to, to: from }), periodOfQuery({ from, to: from }), periodOfQuery({ from }), periodOfQuery({ to }), periodOfQuery({ from: "x", to })]).toStrictEqual([null, null, null, null, null]);
    expect(filtersOf({ from, to }, null)).toMatchObject({ from, to });
    expect(filtersOf({ from: to, to: from }, null)).not.toHaveProperty("from");
  });
});

describe("what HQ may do with a job", () => {
  it("has no step reached for a cancelled job, and the held one at “In progress”", () => {
    expect(stepper("cancelled", true).map((s) => s.state)).toStrictEqual(["todo", "todo", "todo", "todo", "todo"]);
    expect(stepper("on_hold", true).map((s) => s.state)).toStrictEqual(["done", "done", "current", "todo", "todo"]);
  });

  it("holds a submitted job too, and cancels it only after that", () => {
    expect(controls("submitted")).toStrictEqual({ hold: true, resume: false, cancel: false, cancelWhy: "Put the job on hold first." });
    expect(controls("requested")).toStrictEqual({ hold: false, resume: false, cancel: true, cancelWhy: null });
  });

  it("books no time that starts now, nor one nobody is free for", () => {
    const person = { id: "m", displayName: "Aina" };
    const rows = preferredRows(preferred([slot("2026-09-21T01:30:00Z", "2026-09-21T03:30:00Z"), slot("2026-09-22T01:30:00Z", "2026-09-22T03:30:00Z"), slot("2026-09-23T01:30:00Z", "2026-09-23T03:30:00Z")]), [[person], [], [person]], NOW);
    expect(rows.map((r) => [r.hq, r.fits, r.people.length, r.plan])).toStrictEqual([["in the past", false, 0, false], ["no qualified HQ technician free", false, 0, false], ["Aina", true, 1, false]]);
  });

  it("names three contractors, then how many more", () => {
    expect([contractorNames([]), contractorNames(["C", "A", "B"]), contractorNames(["D", "C", "A", "B"])]).toStrictEqual(["—", "A, B, C", "A, B, C and 1 more"]);
  });
});

describe("the lengths and amounts", () => {
  it("counts characters as the API does, so an emoji is one", () => {
    const tooLong = "A description of 1–200 characters is required.";
    expect([cost("🔧".repeat(200)), cost("🔧".repeat(201)), cost(" ")]).toStrictEqual([null, tooLong, tooLong]);
    expect([contactError("🔧".repeat(200)), contactError("🔧".repeat(201))]).toStrictEqual([null, "Up to 200 characters."]);
  });

  it("takes an amount with spaces around it, and at most two decimals", () => {
    expect([cost("Labour", " 45.50 "), cost("Labour", "45.555")]).toStrictEqual([null, "Enter a non-negative amount with at most two decimals."]);
  });

  it("lists the currencies of a total in one order", () => {
    expect(costTotals([line("USD"), line("MYR")]).actual).toBe("1.00 MYR + 1.00 USD");
  });

  it("takes a symptom of 10 to 2000 characters without its spaces", () => {
    const refused = "Describe the symptom in 10–2000 characters.";
    expect(["x".repeat(10), `${"x".repeat(9)}   `, "x".repeat(2000), "x".repeat(2001)].map((symptom) => request({ symptom }).symptom)).toStrictEqual([undefined, refused, undefined, refused]);
  });

  it("takes times of 1 to 4 hours from tomorrow in Kuala Lumpur", () => {
    const length = "Each time is 1–4 hours long.", day = "Times start on a later day than today (Kuala Lumpur).";
    expect([timed("2026-09-22T02:00:00Z", "2026-09-22T03:00:00Z"), timed("2026-09-22T02:00:00Z", "2026-09-22T06:00:00Z"), timed("2026-09-22T02:00:00Z", "2026-09-22T02:59:00Z"), timed("2026-09-22T02:00:00Z", "2026-09-22T06:01:00Z")])
      .toStrictEqual([undefined, undefined, length, length]);
    // 23:59 of the day is still today; a minute later, in UTC the same day, is tomorrow
    expect([timed("2026-09-21T15:59:00Z", "2026-09-21T17:00:00Z"), timed("2026-09-21T16:00:00Z", "2026-09-21T17:00:00Z")]).toStrictEqual([day, undefined]);
  });
});

describe("the assignees of the filter", () => {
  it("lists those whose access ended last, from the moment it ends", () => {
    const groups = assigneeGroups([member("1", "Aina", "2026-09-21T01:30:00Z"), member("2", "Zul", null), member("3", "Mei", "2026-09-21T01:31:00Z")], new Map([["o", "HQ"]]), NOW);
    expect(groups).toStrictEqual([{ org: "HQ", people: [{ id: "3", name: "Mei" }, { id: "2", name: "Zul" }, { id: "1", name: "Aina (access ended)" }] }]);
  });
});

describe("a customer's alert rule", () => {
  it("takes a name of 120 characters, emoji included", () => {
    expect([named("🌡".repeat(120)), named("🌡".repeat(121))]).toStrictEqual([undefined, "Name is 1–120 characters."]);
  });
});
