import { describe, expect, it, vi } from "vitest";
import { alertNext, alertTitle, inboxAlerts, type ApiAlert } from "@ac/web/lib/alerts";
import { inboxRow, NOTIFICATION_KEYS, type ApiNotification } from "@ac/web/lib/notifications";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { ms } from "@ac/web/lib/i18n-ms";
import { must } from "./must";

const TEXT_2026_09_14T01_00_00Z = "2026-09-14T01:00:00Z";
const BEDROOM_AC = "Bedroom AC";
const CONTRACTOR = "contractor";
const TECHNICIAN = "technician";
const PAYMENT_REMINDER = "payment_reminder";
const ACKNOWLEDGED = "acknowledged";

const note = (over: Partial<ApiNotification>): ApiNotification => {
  return {
    id: "n1", version: 1, type: "job_update", sourceAlertId: null, target: { kind: "job", id: "job-1" }, templateKey: "job_update",
    params: { targetName: "job-1", at: TEXT_2026_09_14T01_00_00Z, status: "requested", reason: null, message: null }, channel: "inApp", occurredAt: TEXT_2026_09_14T01_00_00Z, readAt: null, ...over,
  };
};

const alert = (id: string, severity: ApiAlert["severity"], status: string, over: Partial<ApiAlert> = {}): ApiAlert => {
  return {
    id, unitId: "u1", type: "sensor", severity, status, causeCode: "unknown", evidenceKind: "inferred", evidenceText: "Cleaning due (250 h of run time since the last cleaning). Not a fault.", detectedAt: TEXT_2026_09_14T01_00_00Z, ...over,
  };
};

describe("inbox rows and alert rows", () => {
  it("titles by template, links the target and hides the in-app channel", () => {
    const r = inboxRow(note({}), "client");
    expect([r.t, r.d, r.href, r.read]).toStrictEqual(["Job update — job-1", "Requested", "/customer/maintenance?jobId=job-1", false]);
    expect(inboxRow(note({ channel: "email" }), "client").d).toBe("Requested · email");
    // a failed device operation (IR753) reads "Failed", worded in the display language
    const failedOp = note({ type: "device_operation", templateKey: "device_operation", target: { kind: "device", id: "d1" }, params: { ...note({}).params, targetName: "AC-DEMO-0002", status: "failed" } });
    expect(inboxRow(failedOp, "admin").d).toBe("Failed");
    expect(inboxRow(failedOp, "admin", { locale: "ms", timeZone: "UTC" }).d).toBe("Gagal");
    expect(inboxRow(note({ channel: "email" }), "client", { locale: "ms", timeZone: "UTC" }).d).toBe("Diminta · e-mel"); // the channel in words too (IR488)
    expect(inboxRow(note({ type: "fault", templateKey: "alert", sourceAlertId: "a1", target: { kind: "unit", id: "u1" }, params: { ...note({}).params, targetName: BEDROOM_AC, status: "open" } }), "client"))
      .toMatchObject({ t: "Alert on Bedroom AC", href: "/customer/alerts" });
    // DEC-110, IR846: HQ's notice of a suspected restriction bypass says so, in the display language
    const bypass = note({ type: "fault", templateKey: "alert", sourceAlertId: "a2", target: { kind: "unit", id: "u1" }, params: { ...note({}).params, targetName: BEDROOM_AC, status: "restriction_bypass" } });
    expect([inboxRow(bypass, "admin").d, inboxRow(bypass, "admin", { locale: "ja", timeZone: "UTC" }).d]).toStrictEqual([
      "Restriction may be bypassed — HQ checks the unit", "制限が回避された可能性 — HQ がユニットを確認します",
    ]);
  });

  it("does not link a notice whose page no longer opens for the reader (IR602)", () => {
    // an offer HQ withdrew before the company accepted it: the notice stays, readable, without a dead link
    const withdrawn = inboxRow(note({ params: { ...note({}).params, status: "cancelled" }, targetOpen: false }), CONTRACTOR);
    expect([withdrawn.t, withdrawn.d, withdrawn.href]).toStrictEqual(["Job update — job-1", "Cancelled", ""]);
    expect(inboxRow(note({ targetOpen: true }), CONTRACTOR).href).toBe("/partner/jobs/job-1");
    expect(inboxRow(note({}), TECHNICIAN).href).toBe("/technician/jobs/job-1"); // a fixture without the field links as before
  });

  it("titles and times a row in the user's display language and time zone (FR-X01, IR258)", () => {
    expect(inboxRow(note({}), "client").w).toBe("14 Sept 2026, 9:00 am MYT");
    const r = inboxRow(note({}), "client", { locale: "ms", timeZone: "Asia/Tokyo" });
    expect([r.t, r.d, r.w]).toStrictEqual(["Kemas kini kerja — job-1", "Diminta", "14 Sep 2026, 10:00 PG GMT+9"]);
    expect(inboxRow(note({ templateKey: "unknown" }), TECHNICIAN, { locale: "ms", timeZone: "UTC" }).t).toBe("Pemberitahuan — job-1");
  });

  it("opens Filter care from a cleaning reminder (IR239)", () => {
    const r = inboxRow(note({ type: "cleaning_due", templateKey: "alert", sourceAlertId: "a1", target: { kind: "unit", id: "u1" },
      params: { targetName: BEDROOM_AC, at: TEXT_2026_09_14T01_00_00Z, status: "open", reason: null, message: "Cleaning due (268 h of run time since the last cleaning). Not a fault." } }), "client");
    expect([r.t, r.d, r.href]).toStrictEqual(["Filter cleaning due on Bedroom AC", "Cleaning due (268 h of run time since the last cleaning). Not a fault. · Unresolved", "/customer/maintenance?tab=filter-care"]);
  });

  it("words the status, the reason and the message in the display language (IR481)", () => {
    expect(NOTIFICATION_KEYS.filter((key) => !Object.hasOwn(ms, key))).toStrictEqual([]);
    const malay = { locale: "ms" as const, timeZone: "UTC" };
    // an access-release notice (IR439): the job is back to accepted and the reason is a code
    const released = note({ params: { ...note({}).params, status: "accepted", reason: "technician_access_ended" } });
    expect(inboxRow(released, CONTRACTOR).d).toBe("Technician’s access ended — to be reassigned · Accepted");
    expect(inboxRow(released, CONTRACTOR, malay).d).toBe(`${must(ms["Technician’s access ended — to be reassigned"])} · ${must(ms.Accepted)}`);
    expect(inboxRow(note({ params: { ...note({}).params, status: "in_progress" } }), TECHNICIAN).d).toBe("In progress");
    // a status the API filled in from the type (a seeded alert notification has none) is left out; an unknown one stays
    expect(inboxRow(note({ type: "fault", templateKey: "alert", params: { ...note({}).params, status: "fault" } }), "client").d).toBe("");
    expect(inboxRow(note({ params: { ...note({}).params, status: "paused_by_device" } }), "client").d).toBe("paused_by_device");
    // the firmware campaign's advance notice (IR339) is dated again in the display language
    const firmware = note({ type: "device_operation", templateKey: "device_operation", target: { kind: "unit", id: "u1" },
      params: { ...note({}).params, status: "scheduled", message: "Firmware update from 3 Nov 2026, 02:00–04:00 local time. The AC may restart for about 2 minutes." } });
    expect(inboxRow(firmware, "client").d).toBe("Firmware update from 3 Nov 2026, 02:00–04:00 local time. The AC may restart for about 2 minutes. · Scheduled");
    expect(inboxRow(firmware, "client", malay).d).toBe("Kemas kini perisian tegar dari 3 Nov 2026, 02:00–04:00 waktu tempatan. AC mungkin dimulakan semula selama kira-kira 2 minit. · Dijadualkan");
    expect(inboxRow(note({ params: { ...note({}).params, message: "Firmware update from 3 Foo 2026, 02:00–04:00 local time. The AC may restart for about 2 minutes." } }), "client").d)
      .toBe("Firmware update from 3 Foo 2026, 02:00–04:00 local time. The AC may restart for about 2 minutes. · Requested");
  });

  it("names the amount of a payment reminder (IR488)", () => {
    const n = note({ type: PAYMENT_REMINDER, templateKey: PAYMENT_REMINDER, target: { kind: "invoice", id: "i1" },
      params: { targetName: "INV-2026-09-0003", at: TEXT_2026_09_14T01_00_00Z, status: PAYMENT_REMINDER, reason: null, message: null, amountMinor: 12_000, currency: "MYR" } });
    expect([inboxRow(n, "client").t, inboxRow(n, "client").d, inboxRow(n, "client").href]).toStrictEqual(["Payment reminder — INV-2026-09-0003", "Amount due 120.00 MYR", "/customer/payments/i1"]);
    expect(inboxRow(n, "client", { locale: "ms", timeZone: "UTC" }).d).toBe("Jumlah perlu dibayar 120.00 MYR");
    expect(inboxRow(note({ ...n, params: { ...n.params, amountMinor: null } }), "client").d).toBe(""); // no amount, no line
  });

  it("opens the certifications from a certificate reminder and names its expiry day (BR-P09, IR336)", () => {
    const n = note({ type: "certificate_expiry", templateKey: "certificate_expiry", target: { kind: "certificate", id: "c1" },
      params: { targetName: "Aisha · Indoor AC", at: "2026-10-13T20:00:00Z", status: "expiring", reason: null, message: null } });
    const r = inboxRow(n, CONTRACTOR);
    expect([r.t, r.d, r.href]).toStrictEqual(["Certificate expiring — Aisha · Indoor AC", "Expires 14 Oct 2026", "/partner/team?tab=certifications"]);
    expect([inboxRow(n, CONTRACTOR, { locale: "ms", timeZone: "UTC" }).t, inboxRow(n, CONTRACTOR, { locale: "ms", timeZone: "UTC" }).d])
      .toStrictEqual(["Sijil hampir tamat — Aisha · Indoor AC", "Tamat tempoh 13 Okt 2026"]);
  });

  it("opens Warranty & coverage from a warranty reminder and names the end day (BR-A19, IR340)", () => {
    const n = note({ type: "warranty_expiring", templateKey: "warranty_expiring", target: { kind: "unit", id: "u1" },
      params: { targetName: BEDROOM_AC, at: "2026-10-13T16:00:00Z", status: "expiring", reason: null, message: null } });
    const r = inboxRow(n, "admin");
    expect([r.t, r.d, r.href]).toStrictEqual(["Warranty ending — Bedroom AC", "Warranty ends 14 Oct 2026 · no maintenance contract", "/admin/units?tab=warranty"]);
    const malay = inboxRow(n, "admin", { locale: "ms", timeZone: "UTC" });
    expect([malay.t, malay.d]).toStrictEqual(["Waranti hampir tamat — Bedroom AC", "Waranti tamat 13 Okt 2026 · tiada kontrak penyelenggaraan"]);
  });

  it("lists alerts with their status and the read state of their notifications (DD-C08, IR242)", () => {
    const rows = inboxAlerts([
      alert("rem", "normal", "open", { type: "maintenance" }), alert("old", "critical", "resolved", { resolvedAt: "2026-09-14T02:00:00Z", resolutionReason: "filter cleaned" }),
      alert("win", "warning", ACKNOWLEDGED, { causeCode: "window_open", acknowledgedAt: "2026-09-14T01:30:00Z", detectedAt: "2026-09-14T00:30:00Z" }), alert("hot", "critical", "open"),
    ], [{ id: "n1", version: 1, sourceAlertId: "win", readAt: null }, { id: "n2", version: 2, sourceAlertId: "hot", readAt: "2026-09-14T01:05:00Z" }, { id: "n3", version: 1, sourceAlertId: null, readAt: null }],
    () => ({ name: BEDROOM_AC, place: "Home A › Bedroom" }));
    expect(rows.map((r) => [r.id, r.group, r.status.text, r.unread.length, r.notes])).toStrictEqual([["hot", "attn", "Unresolved", 0, 1], ["win", "attn", "Acknowledged", 1, 1], ["old", "info", "Resolved", 0, 0], ["rem", "info", "Unresolved", 0, 0]]);
    expect([rows[3]?.title, rows[3]?.kind, rows[3]?.status.tone, rows[2]?.status.detail, rows[1]?.unread, rows[0]?.where])
      .toStrictEqual(["Filter cleaning reminder", "Maintenance reminder", "muted", "Resolved 14 Sept 2026, 10:00 am MYT · filter cleaned", [{ id: "n1", version: 1 }], "Bedroom AC · Home A › Bedroom · detected 14 Sept 2026, 9:00 am MYT"]);
    expect(rows.map((r) => r.status.state)).toStrictEqual(["open", ACKNOWLEDGED, "resolved", "open"]);
    // a load cause is only suspected, never a fault (Figma 06a, DD-C08, IR315); an inspection record says so first
    expect(rows.map((r) => r.kind)).toStrictEqual(["Fault", "Load cause (possible)", "Fault", "Maintenance reminder"]);
    expect(inboxAlerts([alert("ins", "normal", "open", { causeCode: "insulation_loss", evidenceKind: "inspection" }), alert("loss", "warning", "open", { causeCode: "insulation_loss" })], [], vi.fn()).map((r) => r.kind))
      .toStrictEqual(["Load cause (possible)", "Inspection record"]);
    // the user's language and display time zone (IR261); a resolution reason the system wrote is worded too (IR481)
    const [, win, old] = inboxAlerts([alert("hot", "critical", "open"), alert("win", "warning", ACKNOWLEDGED, { causeCode: "window_open", acknowledgedAt: "2026-09-14T01:30:00Z" }), alert("old", "critical", "resolved", { resolvedAt: "2026-09-14T02:00:00Z", resolutionReason: "filter cleaned" })],
      [], () => ({ name: BEDROOM_AC, place: "" }), i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" }));
    expect([win?.title, win?.kind, win?.status.text, win?.status.detail, old?.status.detail, old?.where, old?.evidence.split(":", 1)[0]]).toStrictEqual([
      "Kemungkinan tingkap terbuka", "Punca beban (mungkin)", "Diakui", "Diakui 14 Sep 2026, 10:30 PG GMT+9 · masih belum selesai", "Diselesaikan 14 Sep 2026, 11:00 PG GMT+9 · penapis dibersihkan", "Bedroom AC · dikesan 14 Sep 2026, 10:00 PG GMT+9", "Bukti (disimpulkan)",
    ]);
  });

  // IR800: every unresolved alert names a next step (by cause, then type, then kind); a resolved one needs none
  it("says what to do about each unresolved alert", () => {
    const next = (over: Partial<ApiAlert>, status = "open") => alertNext(alert("a", "warning", status, over));
    expect([
      next({ causeCode: "window_open" }), next({ type: "maintenance" }), next({ type: "quality" }), next({ type: "tamper" }), next({}), next({ evidenceKind: "inspection" }), next({}, "resolved"),
    ]).toStrictEqual([
      "Check that the room's windows and doors are closed. If nobody is in the room, turn the AC off.",
      "Book a filter cleaning. The AC keeps working, but cools less well until then.",
      "Air the room or switch on ventilation, then check Air quality for the latest readings.",
      "Check whether someone opened the AC's cover. If nobody should have, request a repair.",
      "Request a repair. A technician checks the AC.",
      "A technician's note. Nothing to do unless the problem comes back.",
      null,
    ]);
    const [win] = inboxAlerts([alert("win", "warning", "open", { causeCode: "window_open" })], [], vi.fn(), i18nOf({ locale: "ms", timeZone: "UTC" }));
    expect(win?.next).toBe("Pastikan tingkap dan pintu bilik ditutup. Jika tiada orang di dalam bilik, matikan AC.");
  });

  // DEC-110, IR844: a device fault under a restriction is a suspected bypass, titled and explained as such
  it("names a suspected restriction bypass and what to do about it", () => {
    const bypass = alert("b", "critical", "open", { type: "restriction_bypass" });
    expect([alertTitle(bypass), alertNext(bypass), alertTitle(bypass, translator("ja")), alertNext(bypass, translator("id"))]).toStrictEqual([
      "Restriction may be bypassed",
      "The AC's restriction device stopped working while a restriction is on. Reconnect it and keep it in sight of the AC; HQ checks the unit.",
      "制限が回避された可能性",
      "Perangkat pembatasan AC berhenti bekerja saat pembatasan aktif. Sambungkan kembali dan letakkan menghadap AC; HQ akan memeriksa unit ini.",
    ]);
  });
});

describe("an alert's title by its rule (IR905)", () => {
  const sensor = { causeCode: "unknown", type: "sensor" } as const;
  it("names a sensor alert after its rule: a default rule in the display language, a customer's own as given", () => {
    expect(alertTitle({ ...sensor, rule: { name: "AC offline" } })).toBe("AC offline");
    expect(alertTitle({ ...sensor, rule: { name: "AC offline" } }, translator("ja"))).toBe("エアコンがオフライン");
    expect(alertTitle({ ...sensor, rule: { name: "Dust / filter" } }, translator("ms"))).toBe("Habuk / penapis");
    expect(alertTitle({ ...sensor, rule: { name: "  Bedroom too hot " } })).toBe("Bedroom too hot");
  });
  it("keeps the suspected cause first, the type without a rule, and the type for other kinds", () => {
    expect(alertTitle({ causeCode: "window_open", type: "sensor", rule: { name: "AC offline" } })).toBe("Possible open window");
    expect(alertTitle({ ...sensor, rule: null })).toBe("Sensor alert");
    expect(alertTitle({ ...sensor, rule: { name: " " } })).toBe("Sensor alert");
    expect(alertTitle({ ...sensor })).toBe("Sensor alert");
    expect(alertTitle({ causeCode: "unknown", type: "maintenance", rule: { name: "Clogged filter" } })).toBe("Filter cleaning reminder");
  });
});
