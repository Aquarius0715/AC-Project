import { describe, expect, it } from "vitest";
import { ms } from "@ac/web/lib/i18n-ms";
import { agreedSlots, classifyBy, contractorNames, controls, costLineOf, costTotals, delivery, extendDefault, fromZonedInput, LISTED, money, jobRequestErrors as jobRequestErrors, periodChip, reportCard, returnReason, reviewModeOf, facts, filtersOf, hqRefusal, HQ_REFUSAL_KEYS, hqRow, longSlot, nextDay, offerDefaults, preferredRows, slotText, sortOf, stageOf, stepper, tomorrowIn, zonedInput, type ApiHqJob, type ApiHqRow, type Names } from "@ac/web/lib/adminJobs";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { must } from "./must";
import type { ApiWorkReport } from "@ac/web/lib/partnerReview";

const ASIA_TOKYO = "Asia/Tokyo";
const TECH_INTERNAL_A = "tech-internal-a";
const TEXT_2026_09_22T04_00_00Z = "2026-09-22T04:00:00Z";
const TEXT_2026_09_22T02_00_00Z = "2026-09-22T02:00:00Z";
const TEXT_2026_09_23T02_00_00Z = "2026-09-23T02:00:00Z";
const TEXT_2026_09_23T04_00_00Z = "2026-09-23T04:00:00Z";
const PERIODIC_PLAN = "periodic_plan";
const TIME_PROPOSED = "time_proposed";
const JOB_C02_ORIG = "job-c02-orig";
const IN_PROGRESS = "in_progress";
const TECHNICIAN = "Technician";
const TEXT_2026_09_22T01_30_00_000Z = "2026-09-22T01:30:00.000Z";
const VALIDATION_2 = "VALIDATION";
const ERROR_VALIDATION = "error.validation";
const CONTACTWINDOW = "contactWindow";
const TEXT_2026_09_15T03_40_00Z = "2026-09-15T03:40:00Z";
const TEXT_2026_12_08T02_00_00Z = "2026-12-08T02:00:00Z";
const TEXT_2026_12_08T03_00_00Z = "2026-12-08T03:00:00Z";
const ASIA_KUALA_LUMPUR = "Asia/Kuala_Lumpur";

const deliveryOf = (...args: Parameters<typeof delivery>) => must(delivery(...args)); // the delivery a test expects

const MS = i18nOf({ locale: "ms", timeZone: ASIA_TOKYO });

const NOW = Date.parse("2026-09-21T01:30:00Z"); // Mon 09:30 KL
const slot = (s: string, e: string) => ({ startAt: s, endAt: e });
const names: Names = {
  units: new Map([["u1", "Bedroom AC"]]), customers: new Map([["org-a", "Demo Customer A"]]),
  people: new Map([["m-int", TECH_INTERNAL_A], ["m-ext", "tech-external-a"]]), orgs: new Map([["org-c", "Demo Contractor A"]]),
};
const unitOrg = new Map([["u1", "org-a"]]);
const row = (over: Partial<ApiHqRow>): ApiHqRow => {
  return ({
    projection: "summary", id: "job-1-aaaa", version: 3, unitId: "u1", type: "reactive", status: "requested", dueAt: TEXT_2026_09_22T04_00_00Z, requestedSlot: slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z),
    scheduledSlot: null, assignmentId: null, origin: "client_request", preferredSlots: [slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z), slot(TEXT_2026_09_23T02_00_00Z, TEXT_2026_09_23T04_00_00Z)],
    severity: "normal", displayStatus: "requested", assignmentAcknowledgement: null, technicianMembershipId: null, accessValidFrom: null, accessValidUntil: null,
    createdAt: "2026-09-18T01:00:00Z", followUpOfJobId: null, followUpClass: null, ...over,
  });
};
const job = (over: Partial<ApiHqJob>): ApiHqJob => {
  return ({
    projection: "detail", id: "job-1-aaaa", version: 4, unitId: "u1", type: "reactive", status: "requested", symptom: "Water dripping", contactWindow: "9:00–18:00", origin: "client_request", planId: null, occurrenceAt: null,
    requestedSlot: slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z), preferredSlots: [slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z), slot("2026-09-20T02:00:00Z", "2026-09-20T04:00:00Z")], preferenceRound: 1,
    slotProposal: null, partnerSlotProposal: null, scheduledSlot: null, dueAt: TEXT_2026_09_22T04_00_00Z, startedAt: null, completedAt: null, contractorOrgId: null, createdAt: "2026-09-18T01:00:00Z",
    followUpOfJobId: null, followUpClass: null, assignment: null, offer: null, reportRefs: [], draftReportRef: null, costs: [], ...over,
  });
};

/** An assigned job whose booked time ends at `scheduledEnd` (IR642). */
const assigned = (scheduledEnd: string, over: Partial<ApiHqJob["assignment"] & object> = {}) => job({
  status: "assigned", assignment: { technicianMembershipId: "m-int", scheduledStart: "2026-09-20T02:00:00Z", scheduledEnd, status: "active", acknowledgement: "accepted", cantMakeReason: null, alternativeSlot: null, ...over },
});
/** A job the contractor accepted and assigned nobody, with the candidate times it was offered (IR642). */
const accepted = (candidateSlots: ReturnType<typeof slot>[]) => deliveryOf(job({
  status: "accepted", contractorOrgId: "org-c",
  offer: { id: "o", contractorOrgId: "org-c", offerExpiresAt: "2026-09-19T10:00:00Z", accessValidFrom: "2026-09-19T01:00:00Z", accessValidUntil: "2026-09-25T01:00:00Z", decision: "accept", decidedAt: "2026-09-19T02:00:00Z", declineReason: null, candidateSlots },
}), names, NOW);

describe("HQ maintenance jobs", () => {
  it("builds the filters of the scope and the filter bar", () => {
    expect(filtersOf({ customerId: "c1", origin: PERIODIC_PLAN, delivery: "internal", assignee: "m-int", overdue: "1", stage: TIME_PROPOSED }, "org-hq")).toStrictEqual({ customerId: "c1", origin: PERIODIC_PLAN, organizationId: "org-hq", membershipId: "m-int", overdueOnly: true, proposalPending: true });
    expect(filtersOf({ delivery: "org-c", stage: "requested" }, "org-hq")).toStrictEqual({ organizationId: "org-c", status: "requested", proposalPending: false });
    expect(filtersOf({ stage: "requested" }, null, false)).toStrictEqual({});
    // the type and "not cancelled" go to jobs.list, so its total counts what the list shows (IR290)
    expect(filtersOf({ type: "periodic" }, null)).toStrictEqual({ type: "periodic", statuses: LISTED });
    expect([filtersOf({ type: "repair" }, null).type, LISTED.includes("cancelled"), filtersOf({ stage: "on_hold" }, null).statuses]).toStrictEqual([undefined, false, undefined]);
    expect([stageOf("on_hold"), stageOf("x"), sortOf("dueAt"), sortOf("x")]).toStrictEqual(["on_hold", null, "dueAt", "status"]);
  });

  it("describes each row with what is next", () => {
    expect(hqRow(row({}), NOW, names, unitOrg)).toMatchObject({ title: "Bedroom AC", customer: "Demo Customer A", type: "Repair", status: "requested", line: "2 preferred times · book one or propose" });
    expect(hqRow(row({ displayStatus: TIME_PROPOSED }), NOW, names, unitOrg)).toMatchObject({ status: TIME_PROPOSED, line: "Time proposed · waiting for the client" });
    const late = hqRow(row({ status: "assigned", displayStatus: "assigned", scheduledSlot: slot("2026-09-20T02:00:00Z", "2026-09-20T04:00:00Z"), technicianMembershipId: "m-int", assignmentAcknowledgement: "cant_make" }), NOW, names, unitOrg);
    expect([late.badge, late.line, late.lineTone]).toStrictEqual([{ status: "assigned", overdue: true }, "tech-internal-a · can’t make it · window ended", "warn"]);
    // a pending follow-up names the original job and the classify-by time (IR114, Figma Admin 06-17); classified, the status line returns
    const follow = hqRow(row({ followUpOfJobId: JOB_C02_ORIG, followUpClass: "pending", createdAt: "2026-09-22T03:05:00Z" }), NOW, names, unitOrg);
    expect([follow.line, follow.lineTone]).toStrictEqual(["Follow-up of job-c02- · classify by 23 Sept 2026, 11:05 am MYT", "warn"]);
    expect(hqRow(row({ followUpOfJobId: JOB_C02_ORIG, followUpClass: "rework" }), NOW, names, unitOrg).line).toBe("2 preferred times · book one or propose");
    expect(hqRow(row({ followUpOfJobId: JOB_C02_ORIG, followUpClass: "pending", createdAt: "2026-09-22T03:05:00Z" }), NOW, names, unitOrg, MS).line)
      .toBe("Susulan kepada job-c02- · kelaskan sebelum 23 Sep 2026, 12:05 PTG GMT+9");
  });

  it("shows the stepper, the facts and the delivery", () => {
    expect(stepper(IN_PROGRESS, true).map((s) => s.state)).toStrictEqual(["done", "done", "current", "todo", "todo"]);
    expect(stepper("accepted", false).map((s) => s.label)).toStrictEqual(["Requested", "Offered", "Accepted", "Assigned", "In progress", "Submitted", "Completed"]);
    expect(stepper("completed", true).every((s) => s.state === "done")).toBe(true);
    expect(facts(job({}), names).map((f) => [f.label, f.value, f.sub])).toStrictEqual([
      ["Requested window", "22 Sept, 10:00 am – 12:00 pm MYT", "the client’s 1st preferred time"], ["Due", "22 Sept 2026, 12:00 pm MYT", "= requested end"], ["Scheduled", "not booked", "—"], ["Symptom", "Water dripping", "contact 9:00–18:00"],
    ]);
    const internal = deliveryOf(job({ status: "assigned", assignment: { technicianMembershipId: "m-int", scheduledStart: TEXT_2026_09_22T02_00_00Z, scheduledEnd: TEXT_2026_09_22T04_00_00Z, status: "active", acknowledgement: "cant_make", cantMakeReason: "sick", alternativeSlot: null } }), names, NOW);
    expect([internal.kind, internal.lines, internal.ack?.text, internal.cantMake]).toStrictEqual(["internal", [[TECHNICIAN, "tech-internal-a · assignment 22 Sept, 10:00 am – 12:00 pm MYT"]], "tech-internal-a can’t make this time: “sick”. Any new time needs the client’s approval.", true]);
    const offered = deliveryOf(job({ status: "offered", contractorOrgId: "org-c", offer: { id: "o", contractorOrgId: "org-c", candidateSlots: [slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z)], offerExpiresAt: "2026-09-21T10:00:00Z", accessValidFrom: "2026-09-21T01:00:00Z", accessValidUntil: TEXT_2026_09_23T04_00_00Z, decision: null, decidedAt: null, declineReason: null } }), names, NOW);
    expect([offered.title, offered.lines]).toStrictEqual(["Delivery · contractor Demo Contractor A", [["Times offered", "22 Sept, 10:00 am – 12:00 pm MYT · offer open · expires 21 Sept 2026, 6:00 pm MYT"], ["Access", "21 Sept, 9:00 am – 23 Sept, 12:00 pm MYT"], [TECHNICIAN, "not assigned by the contractor yet"]]]);
    expect(delivery(job({}), names, NOW)).toBeNull();
  });

  // IR642: HQ may propose another time when the booked time is over and nobody started, or every offered time is over
  it("offers another time when the booked time or every offered time has passed", () => {
    const over = deliveryOf(assigned("2026-09-20T04:00:00Z"), names, NOW);
    expect([over.proposable, over.overdue, over.cantMake]).toStrictEqual([true, "The booked time passed and nobody started. Propose another time — the client must accept it.", false]);
    expect([deliveryOf(assigned("2026-09-22T04:00:00Z"), names, NOW).proposable, deliveryOf(assigned("2026-09-22T04:00:00Z"), names, NOW).overdue]).toStrictEqual([false, null]);
    expect(deliveryOf(assigned("2026-09-22T04:00:00Z", { acknowledgement: "cant_make" }), names, NOW)).toMatchObject({ proposable: true, overdue: null, cantMake: true });
    expect(deliveryOf(assigned("2026-09-20T04:00:00Z", { status: "completed" }), names, NOW).proposable).toBe(false);
    expect(accepted([slot("2026-09-20T02:00:00Z", "2026-09-20T04:00:00Z"), slot("2026-09-21T00:00:00Z", "2026-09-21T01:00:00Z")])).toMatchObject({ proposable: true, overdue: "Every time offered to the contractor has passed. Propose another time — the client must accept it." });
    expect(accepted([slot("2026-09-20T02:00:00Z", "2026-09-20T04:00:00Z"), slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z)])).toMatchObject({ proposable: false, overdue: null });
  });

  // the edges the mutation run found no test for (IR1010)
  it("counts a time as passed from its end, and only for a job nobody started", () => {
    const at = new Date(NOW).toISOString();
    expect(deliveryOf(assigned(at), names, NOW).proposable).toBe(true); // ends now: passed
    const started = deliveryOf({ ...assigned("2026-09-20T04:00:00Z"), status: "in_progress" }, names, NOW);
    expect([started.proposable, started.overdue]).toStrictEqual([false, null]);
    expect(accepted([slot("2026-09-21T00:00:00Z", at)]).proposable).toBe(true);
    expect(accepted([])).toMatchObject({ proposable: false, overdue: null }); // nothing was offered
    const offer = { id: "o", contractorOrgId: "org-c", offerExpiresAt: at, accessValidFrom: "2026-09-19T01:00:00Z", accessValidUntil: at, decision: null, decidedAt: null, declineReason: null, candidateSlots: [slot("2026-09-20T02:00:00Z", "2026-09-20T04:00:00Z")] };
    const expired = deliveryOf(job({ status: "offered", contractorOrgId: "org-c", offer }), names, NOW);
    expect([expired.lines[0]?.[1], expired.lines[1]?.[1]]).toStrictEqual(["20 Sept, 10:00 am – 12:00 pm MYT · expired", "19 Sept, 9:00 am – 21 Sept, 9:30 am MYT"]);
    // the access shows as ended once an accepted offer's window is over; the technician the contractor sent completed
    const done = deliveryOf(job({
      status: "completed", contractorOrgId: "org-c", offer: { ...offer, decision: "accept", decidedAt: null },
      assignment: { technicianMembershipId: "m-ext", scheduledStart: "2026-09-20T02:00:00Z", scheduledEnd: "2026-09-20T04:00:00Z", status: "completed", acknowledgement: "cant_make", cantMakeReason: null, alternativeSlot: null },
    }), names, NOW);
    expect([done.lines.map((l) => l[1]), done.cantMake, done.proposable, done.ack?.tone]).toStrictEqual([[
      "20 Sept, 10:00 am – 12:00 pm MYT · accepted", "19 Sept, 9:00 am – 21 Sept, 9:30 am MYT · ended", "tech-external-a · 20 Sept, 10:00 am – 12:00 pm MYT · ended at completion",
    ], false, false, "ok"]);
  });

  it("checks the preferred times, the offer defaults and the controls", () => {
    const rows = preferredRows(job({}), [[{ id: "m-int", displayName: TECH_INTERNAL_A }], [{ id: "m-int", displayName: TECH_INTERNAL_A }]], NOW);
    expect(rows.map((r) => [r.rank, r.text, r.hq, r.fits])).toStrictEqual([[1, "Tue, 22 Sept, 10:00 am – 12:00 pm MYT", TECH_INTERNAL_A, true], [2, "Sun, 20 Sept, 10:00 am – 12:00 pm MYT", "in the past", false]]);
    expect(longSlot(slot("2026-09-28T06:00:00Z", "2026-09-28T08:00:00Z"))).toBe("Mon, 28 Sept, 2:00 – 4:00 pm MYT");
    expect(slotText(slot("2026-09-14T00:00:00Z", "2026-09-20T00:00:00Z"))).toBe("14 Sept, 8:00 am – 20 Sept, 8:00 am MYT");
    expect(offerDefaults([slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z)], NOW)).toStrictEqual({ offerExpiresAt: TEXT_2026_09_22T01_30_00_000Z, accessValidFrom: "2026-09-21T01:30:00.000Z", accessValidUntil: "2026-09-23T04:00:00.000Z" });
    expect(offerDefaults([slot("2026-09-21T05:00:00Z", "2026-09-21T07:00:00Z")], NOW).offerExpiresAt).toBe("2026-09-21T05:00:00.000Z");
    // several offered times (IR636): the answer is due before the last one starts, and access reaches a day past the last one
    expect(offerDefaults([slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z), slot("2026-09-24T02:00:00Z", "2026-09-24T04:00:00Z")], NOW)).toStrictEqual({ offerExpiresAt: TEXT_2026_09_22T01_30_00_000Z, accessValidFrom: "2026-09-21T01:30:00.000Z", accessValidUntil: "2026-09-25T04:00:00.000Z" });
    expect(controls(IN_PROGRESS)).toStrictEqual({ hold: true, resume: false, cancel: false, cancelWhy: "Put the job on hold first." });
    expect(controls("on_hold")).toStrictEqual({ hold: false, resume: true, cancel: true, cancelWhy: null });
    expect(controls("completed").cancelWhy).toBe("Completed and cancelled jobs cannot be cancelled.");
    expect(classifyBy("2026-09-18T03:05:00Z")).toBe("21 Sept 2026, 11:05 am MYT"); // Fri → Mon, a Kuala Lumpur business day
  });

  it("names the refusals", () => {
    expect(hqRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { startAt: "errors.slot_not_agreed" } })).toBe("Start at: only one of the client’s preferred times (or an accepted proposal) can be booked");
    // in Malay, with the field named in words; every refusal text has a Malay entry (IR493)
    expect(hqRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { contactWindow: "error.length" } }, translator("ms"))).toBe("Contact window: sehingga 200 aksara");
    expect(hqRefusal({ code: "CONFLICT", messageKey: "errors.proposal_pending", fieldErrors: {} }, translator("ms"))).toBe(ms["Not saved: {reason}."]?.replace("{reason}", () => must(ms["a proposal is already waiting for the client — withdraw it first"])));
    expect(HQ_REFUSAL_KEYS.filter((k) => !Object.hasOwn(ms, k))).toStrictEqual([]);
    expect(hqRefusal({ code: "CONFLICT", messageKey: "errors.proposal_pending", fieldErrors: {} })).toBe("Not saved: a proposal is already waiting for the client — withdraw it first.");
    expect(hqRefusal({ code: "NOT_FOUND", messageKey: "error.notFound", fieldErrors: {} })).toBe("The job no longer exists in your scope.");
  });

  it("adds up costs per currency and checks a new line", () => {
    const lines = [
      { kind: "estimate", description: "Labour", visibility: "customer", amountMinor: 8000, currency: "MYR" }, { kind: "estimate", description: "Filter", visibility: "customer", amountMinor: 2500, currency: "MYR" },
      { kind: "actual", description: "Labour", visibility: "customer", amountMinor: 8000, currency: "MYR" }, { kind: "actual", description: "Filter (imported)", visibility: "internal", amountMinor: 620, currency: "USD" },
    ] as const;
    expect(costTotals([...lines])).toStrictEqual({ estimate: "105.00 MYR", actual: "80.00 MYR + 6.20 USD" });
    expect(costTotals([])).toStrictEqual({ estimate: "—", actual: "—" });
    expect(money(620, "USD")).toBe("6.20 USD");
    expect(costLineOf({ kind: "actual", description: " Drain pump ", visibility: "customer", amount: "45.5", currency: "MYR" }).line).toStrictEqual({ kind: "actual", description: "Drain pump", visibility: "customer", amountMinor: 4550, currency: "MYR" });
    expect(costLineOf({ kind: "actual", description: "", visibility: "customer", amount: "1", currency: "MYR" }).error).toMatch(/description/);
    expect(costLineOf({ kind: "actual", description: "x", visibility: "customer", amount: "-1", currency: "MYR" }).error).toMatch(/non-negative/);
  });

  // the contact window follows the API's rule (ContactWindowOK, IR64): up to 200 characters, no e-mail address, no run of
  // seven digits once spaces and - ( ) + tabs are removed
  it("checks the contact window of a new job as the API does", () => {
    const base = { unitId: "u1", symptom: "Water dripping from the indoor unit", slots: [slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z)] };
    expect(jobRequestErrors({ ...base, contactWindow: "9:00–18:00" }, NOW)).toStrictEqual({});
    expect(jobRequestErrors({ ...base, contactWindow: "Ring the demo bell" }, NOW)).toStrictEqual({});
    expect(jobRequestErrors({ ...base, contactWindow: "call a@b.c" }, NOW)).toHaveProperty(CONTACTWINDOW);
    expect(jobRequestErrors({ ...base, contactWindow: "012-345 6789" }, NOW)).toHaveProperty(CONTACTWINDOW);
    expect(jobRequestErrors({ ...base, contactWindow: "1234567" }, NOW)).toHaveProperty(CONTACTWINDOW);
    expect(jobRequestErrors({ ...base, contactWindow: "x".repeat(201) }, NOW)).toHaveProperty(CONTACTWINDOW);
    expect(jobRequestErrors({ ...base, contactWindow: "x".repeat(200) }, NOW)).toStrictEqual({});
    // as the API reads it (IR1017): full-width digits, separators and "＠", and the digits of any script count too
    for (const contact of ["０１２－３４５ ６７８９", "call a＠b.c", "٠١٢٣٤٥٦٧", "०१२३४५६७"]) expect(jobRequestErrors({ ...base, contactWindow: contact }, NOW), contact).toHaveProperty(CONTACTWINDOW);
    expect(jobRequestErrors({ ...base, contactWindow: "９:００–１８:００" }, NOW)).toStrictEqual({}); // times are not a phone number
  });

  // the form sends "" for a time while its date or time is cleared or incomplete (zonedInstant): that is a field error, not a crash
  it("reports a preferred time that is not complete instead of throwing", () => {
    const base = { unitId: "u1", symptom: "Water dripping from the indoor unit" };
    const complete = slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z);
    expect(jobRequestErrors({ ...base, slots: [slot("", "")] }, NOW)).toStrictEqual({ slot0: "Enter the date and both times of each preferred time." });
    expect(jobRequestErrors({ ...base, slots: [slot("", TEXT_2026_09_22T04_00_00Z)] }, NOW)).toStrictEqual({ slot0: "Enter the date and both times of each preferred time." });
    expect(jobRequestErrors({ ...base, slots: [complete, slot(TEXT_2026_09_23T02_00_00Z, "")] }, NOW)).toStrictEqual({ slot1: "Enter the date and both times of each preferred time." });
    expect(jobRequestErrors({ ...base, slots: [slot("", "")] }, NOW, MS.t)).toStrictEqual({ slot0: "Masukkan tarikh dan kedua-dua masa bagi setiap masa pilihan." });
  });

  // "Add another time" takes the day after the last one, which may have been cleared
  it("gives the next day, and nothing for a date that is not complete", () => {
    expect(nextDay("2026-09-30")).toBe("2026-10-01");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(nextDay("")).toBe("");
    expect(nextDay("not a date")).toBe("");
  });

  it("checks a new job and the review mode", () => {
    const ok = jobRequestErrors({ unitId: "u1", symptom: "Water dripping from the indoor unit", slots: [slot(TEXT_2026_09_22T02_00_00Z, TEXT_2026_09_22T04_00_00Z), slot(TEXT_2026_09_23T02_00_00Z, TEXT_2026_09_23T04_00_00Z)] }, NOW);
    expect(ok).toStrictEqual({});
    const bad = jobRequestErrors({ unitId: "", symptom: "short", slots: [slot("2026-09-21T06:00:00Z", "2026-09-21T08:00:00Z"), slot(TEXT_2026_09_22T02_00_00Z, "2026-09-22T08:00:00Z"), slot(TEXT_2026_09_23T02_00_00Z, TEXT_2026_09_23T04_00_00Z), slot(TEXT_2026_09_23T02_00_00Z, TEXT_2026_09_23T04_00_00Z)] }, NOW);
    expect(bad).toStrictEqual({ unitId: "Choose the unit.", symptom: "Describe the symptom in 10–2000 characters.", slot0: "Times start on a later day than today (Kuala Lumpur).", slot1: "Each time is 1–4 hours long.", slot3: "The times must differ." });
    expect([reviewModeOf({ contractorOrgId: null }), reviewModeOf({ contractorOrgId: "org-c" })]).toStrictEqual(["normal", "hq_escalation"]);
    expect(extendDefault(TEXT_2026_09_23T04_00_00Z)).toBe("2026-09-24T04:00:00.000Z");
  });

  it("shows the submitted report with the HQ review mode", () => {
    const report: ApiWorkReport = {
      id: "r1", version: 1, jobId: "job-1", authorId: "u-tech", reviewAvailability: { allowed: true, reason: null }, measurements: [{ id: "m", metric: "refrigerant_pressure", value: 412, unit: "kPa", quality: "valid", observedAt: TEXT_2026_09_15T03_40_00Z }],
      items: [
        { id: "i1", componentGroup: "indoor", componentKey: "filter", result: "normal", reason: null, evidenceIds: [], authorId: "u-tech", observedAt: TEXT_2026_09_15T03_40_00Z },
        { id: "i2", componentGroup: "indoor", componentKey: "blower_fan", result: "attention", reason: "reduced on Low", evidenceIds: ["a"], authorId: "u-tech", observedAt: TEXT_2026_09_15T03_40_00Z },
        { id: "i3", componentGroup: "outdoor", componentKey: "fan", result: "not_applicable", reason: "no access", evidenceIds: [], authorId: "u-tech", observedAt: TEXT_2026_09_15T03_40_00Z },
      ],
      parts: [], refrigerant: [], signOff: null, workText: "Cleaned the filter", nextAction: { kind: "none" }, attachmentRefs: [{ id: "a", name: "p.jpg", mime: "image/jpeg", size: 1, status: "ready" }],
      submittedAt: "2026-09-15T03:48:00Z", acceptedAt: null, reviewHistory: [{ reviewerUserId: "u-hq", reportVersion: 1, decision: "return", reason: "Re-check", occurredAt: "2026-09-15T05:00:00Z" }],
    };
    const byUser = new Map([["u-tech", TECH_INTERNAL_A], ["u-hq", "hq-operator"]]);
    const card = reportCard(job({ status: "submitted" }), report, byUser);
    expect([card.title, card.sub, card.mode, card.decide, card.tone]).toStrictEqual(["Work report · version 1", "Submitted 15 Sept 2026, 11:48 am MYT by tech-internal-a · 3 checks · 1 photo", "normal", true, "primary"]);
    expect(card.rows.map((r) => [r.label, r.result, r.photos])).toStrictEqual([["Indoor unit — filter condition", "Normal", []], ["Indoor unit — blower fan", "Attention", ["p.jpg"]], ["Outdoor unit — fan", "Not applicable", []]]); // the finding's linked photo (IR352)
    expect(card.readings).toStrictEqual([["Refrigerant pressure", "412 kPa · recorded"]]);
    expect(card.rework).toStrictEqual([{ label: "Indoor unit — blower fan — attention (reduced on Low)", checked: true }, { label: "Refrigerant pressure — re-measure", checked: false }, { label: "Photos — add more evidence", checked: false }]);
    expect(reportCard(job({ status: "submitted", reportRefs: [{ reportId: "r1", reportVersion: 1 }, { reportId: "r1", reportVersion: 4 }] }), report, byUser).sub).toMatch(/^Resubmitted 15 Sept 2026, 11:48 am MYT/);
    expect(card.reviews).toStrictEqual([{ text: "v1 returned 15 Sept 2026, 1:00 pm MYT by hq-operator — “Re-check”", tone: "warn" }]);
    expect([card.parts, card.next, card.signOff]).toStrictEqual([[], "No follow-up needed", "Not signed"]);
    const full = reportCard(job({ status: "submitted" }), { ...report, parts: [{ name: "Drain pump", quantity: 1, source: "hq_stock", replacesComponentKey: "drain_pan" }],
      nextAction: { kind: "follow_up", date: "2026-09-30T00:00:00Z", note: "Check the pump" }, signOff: { signerName: "Aiko", signedAt: "2026-09-15T03:50:00Z", absentReason: null } }, byUser);
    expect([full.parts, full.next, full.signOff]).toStrictEqual([[["Drain pump × 1", "hq stock · replaces drain pan"]], "Follow-up 2026-09-30 — Check the pump", "Signed by Aiko 15 Sept 2026, 11:50 am MYT"]);
    const esc = reportCard(job({ status: "submitted", contractorOrgId: "org-c" }), report, byUser);
    expect([esc.mode, esc.tone, esc.note]).toStrictEqual(["hq_escalation", "warn", "The contractor reviews its own reports first. HQ may accept or return this one only by escalation, with a reason."]);
    const own = reportCard(job({ status: "submitted" }), { ...report, reviewAvailability: { allowed: false, reason: "self_authored" } }, byUser);
    expect([own.decide, own.note]).toStrictEqual([false, "You submitted this report version, so you cannot accept or return it (self-approval is rejected)."]);
    expect(reportCard(job({ status: "completed" }), report, byUser).note).toMatch(/^Accepted/);
    expect(returnReason(["Airflow — attention"], " Re-check the blower. ")).toBe("Rework: Airflow — attention. Re-check the blower.");
    expect(returnReason([], "Only words")).toBe("Only words");
  });

  it("names the refusals of the review, cost and create actions", () => {
    expect(hqRefusal({ code: "FORBIDDEN", messageKey: "errors.self_review", fieldErrors: {} })).toBe("you contributed to this report version, so another reviewer must decide (self-approval is rejected).");
    expect(hqRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { symptom: "error.length", alternativeSlots: "error.count" } })).toBe("Symptom: 10–2000 characters · Alternative slots: up to two more times");
    expect(hqRefusal({ code: VALIDATION_2, messageKey: ERROR_VALIDATION, fieldErrors: { accessValidUntil: "error.mustExtend" } })).toBe("Access valid until: the new end must be later than the current end and in the future");
  });

  it("books a plan's job at its occurrence when it has no preferred times", () => {
    const planJob = job({ origin: PERIODIC_PLAN, planId: "plan-1", occurrenceAt: TEXT_2026_12_08T02_00_00Z, requestedSlot: slot(TEXT_2026_12_08T02_00_00Z, TEXT_2026_12_08T03_00_00Z), preferredSlots: [] });
    expect(agreedSlots(planJob)).toStrictEqual([slot(TEXT_2026_12_08T02_00_00Z, TEXT_2026_12_08T03_00_00Z)]);
    expect(preferredRows(planJob, [[{ id: "m-int", displayName: TECH_INTERNAL_A }]], NOW).map((r) => [r.rank, r.text, r.fits, r.plan])).toStrictEqual([[1, "Tue, 8 Dec, 10:00 – 11:00 am MYT", true, true]]);
    expect(agreedSlots(job({ preferredSlots: [] }))).toStrictEqual([]);
    expect(agreedSlots(job({ planId: "plan-1", occurrenceAt: TEXT_2026_12_08T02_00_00Z }))).toHaveLength(2); // the client asked for other times
    expect(hqRow(row({ origin: PERIODIC_PLAN, preferredSlots: [], requestedSlot: slot(TEXT_2026_12_08T02_00_00Z, TEXT_2026_12_08T03_00_00Z) }), NOW, names, unitOrg).line).toBe("plan occurrence 8 Dec, 10:00 – 11:00 am MYT · book it");
  });

  it("shows a completed job's assignment as ended (IR234)", () => {
    const done = deliveryOf(job({ status: "completed", assignment: { technicianMembershipId: "m-int", scheduledStart: TEXT_2026_09_22T02_00_00Z, scheduledEnd: TEXT_2026_09_22T04_00_00Z, status: "completed", acknowledgement: "accepted", cantMakeReason: null, alternativeSlot: null } }), names, NOW);
    expect([done.lines, done.ack, done.cantMake]).toStrictEqual([[[TECHNICIAN, "tech-internal-a · assignment 22 Sept, 10:00 am – 12:00 pm MYT · ended at completion"]], { tone: "ok", text: "tech-internal-a completed the job — the assignment ended with it, so tech-internal-a’s time is free again." }, false]);
  });
});

describe("contractors any time can be offered to (IR572)", () => {
  it("names the first three by name and counts the rest", () => {
    expect(contractorNames([])).toBe("—");
    expect(contractorNames(["Demo Contractor B", "Demo Contractor A"])).toBe("Demo Contractor A, Demo Contractor B");
    expect(contractorNames(["E", "D", "C", "B", "A"])).toBe("A, B, C and 2 more");
    expect(contractorNames(["D", "C", "B", "A"], MS.t)).toBe("A, B, C dan 1 lagi");
  });
});

describe("HQ Jobs tab in Malay with the display time zone (IR290)", () => {
  it("words the rows, the facts, the delivery and the refusals, with the times in GMT+9", () => {
    expect(hqRow(row({}), NOW, names, unitOrg, MS)).toMatchObject({ type: "Pembaikan", line: "2 masa pilihan · tempah satu atau cadangkan" });
    expect(periodChip({ from: "2026-09-13T16:00:00.000Z", to: "2026-09-14T01:00:00.000Z" }, MS)).toMatch(/^Masa diminta 14 Sep.* GMT\+9$/);
    expect(stepper("accepted", false, MS.t).map((s) => s.label).slice(0, 3)).toStrictEqual(["Diminta", "Ditawarkan", "Diterima"]);
    const f = facts(job({}), names, MS);
    expect([f[0]?.label, f[0]?.sub, f[2]?.value]).toStrictEqual(["Tetingkap yang diminta", "masa pilihan pertama pelanggan", "belum ditempah"]);
    expect(f[0]?.value).toMatch(/GMT\+9$/); // 11:00 – 1:00 in Tokyo, the client's 10:00–12:00 in Kuala Lumpur
    expect(controls(IN_PROGRESS, MS.t).cancelWhy).toBe("Tangguhkan kerja dahulu.");
    expect(jobRequestErrors({ unitId: "", symptom: "x", slots: [slot("2026-09-21T06:00:00Z", "2026-09-21T08:00:00Z")] }, NOW, MS.t)).toStrictEqual({ unitId: "Pilih unit.", symptom: "Terangkan simptom dalam 10–2000 aksara.", slot0: "Masa bermula pada hari selepas hari ini (Kuala Lumpur)." });
    expect(hqRefusal({ code: "NOT_FOUND", messageKey: "error.notFound", fieldErrors: {} }, MS.t)).toBe("Kerja ini tidak lagi wujud dalam skop anda.");
    expect(returnReason(["Airflow — attention"], "Re-check", MS.t)).toBe("Kerja semula: Airflow — attention. Re-check");
  });

  it("reads the times HQ types in the display time zone and starts the dialogs tomorrow there (NFR-08)", () => {
    expect(zonedInput(TEXT_2026_09_22T01_30_00_000Z, ASIA_TOKYO)).toBe("2026-09-22T10:30");
    expect(fromZonedInput("2026-09-22T10:30", ASIA_TOKYO)).toBe(TEXT_2026_09_22T01_30_00_000Z);
    expect(fromZonedInput(zonedInput(TEXT_2026_09_22T01_30_00_000Z, ASIA_KUALA_LUMPUR), ASIA_KUALA_LUMPUR)).toBe(TEXT_2026_09_22T01_30_00_000Z);
    expect([tomorrowIn(Date.parse("2026-09-21T15:30:00Z"), ASIA_TOKYO), tomorrowIn(Date.parse("2026-09-21T15:30:00Z"), ASIA_KUALA_LUMPUR)]).toStrictEqual(["2026-09-23", "2026-09-22"]); // 00:30 in Tokyo is already the 22nd
  });
});
