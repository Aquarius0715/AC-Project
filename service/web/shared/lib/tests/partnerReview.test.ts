import { describe, expect, it } from "vitest";
import {
  alertRows, availabilityText, dueRow, evidenceCheck, inspectionRows, partLines, readingRows, resultText, returnReason, reworkItems, timeOnSiteText, versionRows,
  type ApiInspectionItem, type ApiReviewJob, type ApiWorkReport,
} from "@ac/web/lib/partnerReview";
import { componentGroups, componentLabel } from "@ac/web/lib/techJob";
import { i18nOf } from "@ac/web/lib/i18n";
import { must } from "./must";
import { lookup } from "@ac/web/lib/lookup";

const TECH_EXTERNAL_A = "tech-external-a";
const TEXT_2026_09_14T01_05_00Z = "2026-09-14T01:05:00Z";
const NOT_SUBMITTED = "not_submitted";
const TEXT_2026_09_13T14_40_00Z = "2026-09-13T14:40:00Z";

const MS_TOKYO = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });

const item = (over: Partial<ApiInspectionItem> = {}): ApiInspectionItem => ({ id: over.componentKey ?? "x", componentGroup: "indoor", componentKey: "filter", result: "normal", reason: null, evidenceIds: [], authorId: "tech-a", observedAt: "2026-09-14T01:00:00Z", ...over });
const report = (over: Partial<ApiWorkReport> = {}): ApiWorkReport => {
  return {
    id: "rep", version: 2, jobId: "job", authorId: "tech-a", reviewAvailability: { allowed: true, reason: null },
    items: [item({ componentGroup: "electrical", componentKey: "wiring", result: "not_applicable", reason: "No exposed wiring" }), item(), item({ componentGroup: "outdoor", componentKey: "compressor", result: "attention", reason: "Noisy" })],
    measurements: [{ id: "m1", componentKey: "refrigerant_pipe", metric: "refrigerant_pressure", value: 460, unit: "kPa", quality: "valid", observedAt: "2026-09-14T01:00:00Z" }],
    parts: [], refrigerant: [], signOff: null, workText: "Cleaned the coil.", nextAction: { kind: "none" },
    attachmentRefs: [{ id: "a1", name: "p1.png", mime: "image/png", size: 10, status: "ready" }, { id: "a2", name: "p2.png", mime: "image/png", size: 10, status: "processing" }],
    submittedAt: "2026-09-14T01:09:00Z", acceptedAt: null, reviewHistory: [], ...over,
  };
};
const job = (over: Partial<ApiReviewJob> = {}): ApiReviewJob => ({ projection: "detail", id: "job", version: 6, status: "submitted", type: "preventive", reportRefs: [{ reportId: "rep", reportVersion: 2 }], ...over });
const names = new Map([["tech-a", TECH_EXTERNAL_A], ["me", "you"]]);

describe("inspection rows", () => {
  it("orders indoor → outdoor → electrical and labels the component", () => {
    const rows = inspectionRows(report().items);
    expect(rows.map((r) => r.label)).toStrictEqual(["Indoor unit — filter condition", "Outdoor unit — compressor", "Electrical — wiring insulation"]);
    expect(rows[2]).toMatchObject({ result: "not_applicable", reason: "No exposed wiring" });
    expect(inspectionRows([item({ componentKey: "new_part" })])[0]?.label).toBe("Indoor unit — new part");
  });
  it("names each item and result as the technician's checklist does (IR597)", () => {
    // the reviewer reads the words the technician chose from: “refrigerant pipe” is an item, its pressure a reading
    for (const { group, keys } of componentGroups) for (const key of keys) {
      const label = must(inspectionRows([item({ componentGroup: group, componentKey: key })])[0]?.label.split(" — ", 2)[1]);
      const word = must(lookup(componentLabel, key)).toLowerCase();
      expect(label.startsWith(word), `${key}: ${label}`).toBe(true);
    }
    expect(Object.values(resultText).map((x) => x.label)).toStrictEqual(["Normal", "Attention", "Not inspected", "Not applicable"]);
  });
  it("offers the items that need rework, as HQ's dialog does, and leads the reason with the ticked ones (IR609)", () => {
    const rows = inspectionRows([
      item({ componentKey: "filter", result: "attention", reason: "Dusty" }), item({ componentKey: "drain_pipe", result: "not_inspected", reason: "Blocked access" }),
      item({ componentKey: "outlet", result: null }), item({ componentKey: "louver" }),
    ]);
    expect(reworkItems(rows, [["Refrigerant pressure (pipe)", "460 kPa"]], 0)).toStrictEqual([
      { label: "Indoor unit — filter condition — attention (Dusty)", checked: true }, { label: "Indoor unit — drain pipe — not inspected (Blocked access)", checked: true },
      { label: "Indoor unit — outlet — no result", checked: true }, { label: "Refrigerant pressure (pipe) — re-measure", checked: false },
      { label: "Photos — add more evidence", checked: true },
    ]);
    expect(reworkItems(rows.slice(3), [], 2)).toStrictEqual([{ label: "Photos — add more evidence", checked: false }]); // a normal item needs no rework
    expect(returnReason(["Indoor unit — filter condition — attention (Dusty)"], " Clean it again. ")).toBe("Rework: Indoor unit — filter condition — attention (Dusty). Clean it again.");
    expect(reworkItems(inspectionRows([item({ componentKey: "filter", result: "attention", reason: "Dusty" })], MS_TOKYO.t), [], 1, MS_TOKYO.t)[0]?.label).toBe("Unit dalaman — keadaan penapis — perhatian (Dusty)");
  });
  it("offers one re-measure item per reading label, as the dialogs key and tick the items by label (IR737)", () => {
    const before = { id: "m1", componentKey: "refrigerant_pipe", metric: "refrigerant_pressure", value: 4.2, unit: "bar", quality: "valid", observedAt: "2026-09-14T01:00:00Z" };
    const readings = readingRows([before, { ...before, id: "m2", value: 4.6 }]); // before and after, same metric and part
    const labels = reworkItems([], readings, 1).map((x) => x.label);
    expect(labels).toStrictEqual(["Refrigerant pressure (refrigerant) — re-measure", "Photos — add more evidence"]);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it("names the photos linked to a finding (IR352)", () => {
    const r = report({ items: [item({ result: "attention", reason: "Dusty", evidenceIds: ["a1", "fedcba9876543210"] })] });
    expect(inspectionRows(r.items, undefined, r.attachmentRefs)[0]?.photos).toStrictEqual(["p1.png", "fedcba98"]); // a photo the report no longer lists keeps its ID
    expect(inspectionRows(report().items)[0]?.photos).toStrictEqual([]);
  });
  it("prints readings with their quality", () => {
    expect(readingRows(report().measurements)).toStrictEqual([["Refrigerant pressure (refrigerant)", "460 kPa · recorded"]]);
    expect(readingRows([{ id: "m", metric: "temperature", value: null, unit: "°C", quality: "missing", observedAt: "" }])).toStrictEqual([["Supply air temperature", "no value"]]);
    expect(readingRows([{ id: "m", componentKey: "outlet", metric: "temperature", value: 20, unit: "°C", quality: "suspect", qualityReason: "unit_mismatch", observedAt: "" }])[0]?.[1]).toBe("20 °C · suspect reading (unit mismatch)");
  });
  it("formats the time on site", () => {
    expect(timeOnSiteText(null)).toBe("not recorded");
    expect(timeOnSiteText({ arrivedAt: TEXT_2026_09_14T01_05_00Z, finishedAt: null, onSiteMinutes: null })).toBe("14 Sept 2026, 9:05 am MYT – now");
    expect(timeOnSiteText({ arrivedAt: TEXT_2026_09_14T01_05_00Z, finishedAt: "2026-09-14T03:40:00Z", onSiteMinutes: 155 })).toBe("14 Sept, 9:05 – 11:40 am MYT (2 h 35 m)");
    expect(timeOnSiteText({ arrivedAt: TEXT_2026_09_14T01_05_00Z, finishedAt: "2026-09-14T03:40:00Z", onSiteMinutes: 155 }, MS_TOKYO)).toBe("14 Sep, 10:05 PG – 12:40 PTG GMT+9 (2 j 35 min)"); // IR274
  });
});

describe("evidence check (DD-P05 step 2)", () => {
  it("accepts a complete report and counts only ready photos", () => {
    const c = evidenceCheck(report(), names);
    expect(c.acceptable).toBe(true);
    expect(c.missing).toStrictEqual([]);
    expect(c.rows.map((r) => [r.label, r.value, r.tone])).toStrictEqual([
      ["Required inspection items", "3 / 3 recorded", "ok"], ["Not-applicable reasons", "2 / 2 given", "ok"], ["Photos", "1 attached", "ok"], ["Readings", "1 recorded", "ok"], ["Contributors to v2", "tech-external-a only", "ok"],
    ]);
  });
  it("names what is missing and lists every contributor", () => {
    const r = report({ items: [item({ result: null }), item({ componentKey: "outlet", result: "attention", reason: " " }), item({ componentKey: "louver", authorId: "hq" })], attachmentRefs: [], measurements: [] });
    const c = evidenceCheck(r, names);
    expect(c.acceptable).toBe(false);
    expect(c.missing).toStrictEqual(["1 inspection item without a result", "1 reason missing"]);
    expect(c.rows[0]).toMatchObject({ value: "2 / 3 recorded", tone: "warn" });
    expect(c.rows[1]).toMatchObject({ value: "0 / 1 given", tone: "warn" });
    expect(c.rows[2]).toMatchObject({ value: "0 attached", tone: "muted" });
    expect(c.rows[4]?.value).toBe("tech-external-a, hq");
    expect(evidenceCheck(report({ items: [item()] }), names).rows[1]?.value).toBe("none needed");
  });
});

describe("review availability (IR31)", () => {
  it("is silent when allowed and explains each refusal", () => {
    expect(availabilityText({ allowed: true, reason: null }, "submitted")).toBeNull();
    expect(availabilityText({ allowed: false, reason: "self_authored" }, "submitted")).toMatch(/cannot approve or return it\. Another reviewer/);
    expect(availabilityText({ allowed: false, reason: "not_current" }, "submitted")).toMatch(/newer version/);
    expect(availabilityText({ allowed: false, reason: NOT_SUBMITTED }, "completed")).toMatch(/accepted; the job is completed/);
    expect(availabilityText({ allowed: false, reason: NOT_SUBMITTED }, "rework_requested")).toMatch(/returned for rework/);
    expect(availabilityText({ allowed: false, reason: NOT_SUBMITTED }, "in_progress")).toMatch(/not been submitted/);
    expect(availabilityText({ allowed: false, reason: "permission_denied" }, "submitted")).toMatch(/Review technician reports/); // the permission in words (IR821)
  });
});

describe("versions & linked alert", () => {
  it("lists each report version with its review, the rework draft and the job due", () => {
    const r = report({ version: 2, reviewHistory: [{ reviewerUserId: "me", reportVersion: 1, decision: "return", reason: "photo missing", occurredAt: "2026-09-14T00:30:00Z" }] });
    const rows = versionRows(job({ reportRefs: [{ reportId: "rep", reportVersion: 1 }, { reportId: "rep", reportVersion: 2 }], draftReportRef: { reportId: "rep", reportVersion: 3 } }), r, TECH_EXTERNAL_A, names);
    expect(rows[0]).toStrictEqual({ title: "v1 · returned 14 Sept 2026, 8:30 am MYT", sub: "by you — photo missing", badge: { label: "Returned", tone: "warn" } });
    expect(rows[1]).toStrictEqual({ title: "v2 · submitted 14 Sept 2026, 9:09 am MYT", sub: "by tech-external-a · reviewing now", badge: { label: "Current", tone: "primary" } });
    expect(rows[2]).toStrictEqual({ title: "v3 · draft", sub: "tech-external-a is working on the rework", badge: { label: "Draft", tone: "muted" } });
    const accepted = versionRows(job({ status: "completed" }), report({ reviewHistory: [{ reviewerUserId: "me", reportVersion: 2, decision: "accept", reason: null, occurredAt: "2026-09-14T01:26:00Z" }] }), TECH_EXTERNAL_A, names);
    expect(accepted[0]).toStrictEqual({ title: "v2 · accepted 14 Sept 2026, 9:26 am MYT", sub: "by you · visible to the customer", badge: { label: "Accepted", tone: "ok" } });
    expect(versionRows(job({ status: "completed" }), report({ reviewHistory: [{ reviewerUserId: "me", reportVersion: 2, decision: "accept", reason: null, occurredAt: "2026-09-14T01:26:00Z" }] }), TECH_EXTERNAL_A, new Map([["me", "anda"]]), MS_TOKYO)[0])
      .toStrictEqual({ title: "v2 · diterima 14 Sep 2026, 10:26 PG GMT+9", sub: "oleh anda · boleh dilihat oleh pelanggan", badge: { label: "Diterima", tone: "ok" } });
  });
  // the branches the mutation run found no test for (IR1010)
  it("shows a version's latest review, and a version nobody reviewed as submitted without a time", () => {
    const twice = report({ reviewHistory: [
      { reviewerUserId: "me", reportVersion: 2, decision: "accept", reason: null, occurredAt: "2026-09-14T02:00:00Z" },
      { reviewerUserId: "tech-a", reportVersion: 2, decision: "return", reason: "redo", occurredAt: "2026-09-14T01:30:00Z" },
    ] });
    expect(versionRows(job({ status: "completed" }), twice, TECH_EXTERNAL_A, names)[0]?.badge?.label).toBe("Accepted");
    const later = report({ reviewHistory: [
      { reviewerUserId: "me", reportVersion: 2, decision: "accept", reason: null, occurredAt: "2026-09-14T02:00:00Z" },
      { reviewerUserId: "tech-a", reportVersion: 2, decision: "return", reason: "redo", occurredAt: "2026-09-14T03:00:00Z" },
    ] }); // the return came last
    expect(versionRows(job({ status: "rework_requested" }), later, TECH_EXTERNAL_A, names)[0]?.badge?.label).toBe("Returned");
    const rows = versionRows(job({ status: "in_progress", reportRefs: [{ reportId: "rep", reportVersion: 1 }, { reportId: "rep", reportVersion: 2 }] }), report({ submittedAt: null }), TECH_EXTERNAL_A, names);
    expect(rows.map((r) => [r.title, r.sub, r.badge?.label ?? null])).toStrictEqual([
      ["v1 · submitted —", "by tech-external-a", null], ["v2 · submitted —", "by tech-external-a", "Current"],
    ]);
    expect(evidenceCheck(report({ measurements: [] }), names).rows[3]).toMatchObject({ value: "0 recorded", tone: "muted" });
  });

  it("shows alerts and the work window", () => {
    expect(alertRows([{ id: "a", type: "sensor", severity: "critical", status: "open", evidenceText: "Vibration anomaly", detectedAt: TEXT_2026_09_13T14_40_00Z }])[0]).toStrictEqual({ title: "Vibration anomaly (alert)", sub: "13 Sept 2026, 10:40 pm MYT · stays open after completion", badge: { label: "Open", tone: "crit" } });
    expect(alertRows([{ id: "a", type: "tamper", severity: "warning", status: "acknowledged", evidenceText: "", detectedAt: TEXT_2026_09_13T14_40_00Z }])[0]).toMatchObject({ title: "tamper (alert)", badge: { label: "Acknowledged", tone: "warn" } });
    expect(alertRows([{ id: "a", type: "sensor", severity: "warning", status: "resolved", evidenceText: "x", detectedAt: TEXT_2026_09_13T14_40_00Z }])[0]).toMatchObject({ sub: "13 Sept 2026, 10:40 pm MYT · resolved", badge: { label: "Resolved", tone: "ok" } });
    expect(dueRow(job({ assignment: { scheduledStart: "2026-09-14T00:00:00Z", scheduledEnd: "2026-09-20T00:00:00Z" } })).sub).toBe("work window 14 Sept, 8:00 am – 20 Sept, 8:00 am MYT");
    expect(dueRow(job({ dueAt: "2026-09-20T00:00:00Z" })).sub).toBe("due 20 Sept 2026, 8:00 am MYT");
    expect(dueRow(job()).sub).toBe("no window");
    expect(alertRows([{ id: "a", type: "sensor", severity: "critical", status: "open", evidenceText: "Vibration anomaly", detectedAt: TEXT_2026_09_13T14_40_00Z }], MS_TOKYO)[0])
      .toStrictEqual({ title: "Vibration anomaly (amaran)", sub: "13 Sep 2026, 11:40 PTG GMT+9 · kekal terbuka selepas penyelesaian", badge: { label: "Terbuka", tone: "crit" } });
    expect(dueRow(job(), MS_TOKYO).sub).toBe("tiada tetingkap");
  });

  it("words the evidence check, refusals and parts in Malay (IR274)", () => {
    const r = report({ items: [item({ result: null }), item({ componentKey: "outlet", result: "attention", reason: " " })], attachmentRefs: [], measurements: [] });
    const c = evidenceCheck(r, names, MS_TOKYO.t);
    expect([c.missing, c.rows.map((x) => [x.label, x.value])]).toStrictEqual([
      ["1 item pemeriksaan tanpa keputusan", "1 sebab tiada"],
      [["Item pemeriksaan wajib", "1 / 2 direkodkan"], ["Sebab tidak berkenaan", "0 / 1 diberikan"], ["Foto", "0 dilampirkan"], ["Bacaan", "0 direkodkan"], ["Penyumbang kepada v2", "tech-external-a sahaja"]],
    ]);
    expect(availabilityText({ allowed: false, reason: NOT_SUBMITTED }, "completed", MS_TOKYO.t)).toBe("Laporan ini telah diterima; kerja telah selesai.");
    const lines = partLines([{ name: "Filter", quantity: 1, source: "van_stock", replacesComponentKey: "filter" }], [{ refrigerant: "R32", cylinderId: "CYL-1", recoveredKg: 0.5, chargedKg: 0.7, leakCheck: "pass" }]);
    expect(lines).toStrictEqual([["Filter × 1", "from van stock · replaces filter condition"], ["R32 · cylinder CYL-1", "recovered 0.5 kg · charged 0.7 kg · leak check passed"]]);
    expect(partLines([], [{ refrigerant: "R32", cylinderId: "CYL-1", recoveredKg: 0.5, chargedKg: 0.7, leakCheck: "not_done" }], MS_TOKYO.t)).toStrictEqual([["R32 · silinder CYL-1", "diperoleh semula 0.5 kg · diisi 0.7 kg · semakan kebocoran tidak dibuat"]]);
  });
});
