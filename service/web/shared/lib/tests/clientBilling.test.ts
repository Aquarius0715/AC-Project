import { describe, expect, it } from "vitest";
import { clientUserRows, inviteError, type ApiClientUser } from "@ac/web/lib/assets";
import type { ApiInvoice } from "@ac/web/lib/billing";
import {
  checkoutStartSchema, dueNotice, paymentPhase, paymentWay, statusFilters, statusQuery,
  clientInvoiceRows, contractCards, inquiryLines, noticeTimeline, noticeUnits, paymentLines, previewText, restrictionNotice, type ClientContract, type ClientPayment,
} from "@ac/web/lib/clientBilling";
import { i18nOf, translator } from "@ac/web/lib/i18n";
import { policyText, type ApiCommand, type ApiRestriction } from "@ac/web/lib/restrictions";
import { must } from "./must";

const TEXT_2026_08_31T16_00_00Z = "2026-08-31T16:00:00Z";
const TEXT_2026_09_13T02_05_00Z = "2026-09-13T02:05:00Z";
const OWNER_X_COM = "owner@x.com";

const dueNoticeOf = (...args: Parameters<typeof dueNotice>) => must(dueNotice(...args)); // the dueNotice a test expects

const MS_TOKYO = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
const NOW = new Date("2026-09-14T01:00:00Z"); // Mon 09:00 KL
const unit = () => ({ name: "Bedroom AC", place: "Home A › 1F" });
const contract: ClientContract = {
  id: "k1aaaaaaaa", version: 1, customerId: "c", customerOrgId: "o", unitIds: ["u1"], planType: "rto", startAt: TEXT_2026_08_31T16_00_00Z, endAt: "2027-08-31T16:00:00Z", priceMinor: 1, currency: "MYR", restrictionEligible: true,
};
const invoice: ApiInvoice = {
  id: "i1", version: 1, number: "INV-2026-09", amountMinor: 12_000, currency: "MYR", contractId: "k1", contractVersion: 1, period: { from: TEXT_2026_08_31T16_00_00Z, to: "2026-09-30T16:00:00Z" },
  dueAt: "2026-09-10T15:59:59Z", status: "unpaid", paymentMethod: null, paymentStatus: null, paidAt: null, // due 23:59:59 KL on 10 Sept — already 11 Sept in Tokyo
};
const restriction = {
  id: "r1", version: 1, createdAt: "", unitIds: ["u1", "u2"], rulesVersion: "1", policy: { kind: "temperature_limit", minimumCoolingSetpoint: 27 }, state: "release_requested", recoveryCases: [],
  perUnit: [
    { unitId: "u1", applyState: "applied", releaseState: "requested", applyCommandIds: ["c1"], releaseCommandIds: ["c2"], observedRestriction: null, observedAt: null, pendingReason: null },
    { unitId: "u2", applyState: "sent_unknown", releaseState: "failed", applyCommandIds: ["c3"], releaseCommandIds: [], observedRestriction: null, observedAt: null, pendingReason: "offline" },
  ],
  noticeAt: "2026-09-10T01:00:00Z", executeAfter: "2026-09-11T01:00:00Z", releaseIntent: { source: "payment", at: TEXT_2026_09_13T02_05_00Z },
  events: [
    { action: "restrictions.schedule", occurredAt: "2026-09-10T01:00:00Z", actorId: "", actorRoleAtTime: "", reason: null, result: "" },
    { action: "restriction.applied", occurredAt: "2026-09-11T01:00:00Z", actorId: "", actorRoleAtTime: "", reason: null, result: "" },
    { action: "payments.release", occurredAt: TEXT_2026_09_13T02_05_00Z, actorId: "", actorRoleAtTime: "", reason: null, result: "" },
  ],
} as ApiRestriction;
const checkoutPayment = (id: string, status: ClientPayment["status"], createdAt: string): ClientPayment => ({
  id, createdAt, status, version: 1, amountMinor: 12_000, currency: "MYR", invoiceId: "i1", method: null, channel: "stripe_checkout", paymentReference: null,
  confirmedAt: null, confirmationReason: null, updatedAt: createdAt,
});
const checkoutStarts = (checkoutUrl: string) => checkoutStartSchema.safeParse({ checkoutUrl, paymentId: "p1" }).success;
const commands = new Map<string, ApiCommand>([["c2", { id: "c2", status: "sent", delivery: "", requestedAt: "", failureCode: null }], ["c3", { id: "c3", status: "expired", delivery: "", requestedAt: "", failureCode: null }]]);

describe("customer contracts & payments in the display language (FR-C10–C12, IR267)", () => {
  it("names contracts and keeps their periods and the due dates on Kuala Lumpur business days", () => {
    expect(contractCards([contract], unit, NOW).map((c) => [c.name, c.sub, c.period, c.plan, c.status])).toStrictEqual([["RTO Plan", "k1aaaaaa · 1 Sept 2026 → 1 Sept 2027", "1 Sept 2026 → 1 Sept 2027", "Rent-to-own (RTO)", "Active"]]);
    // the short start drops its year only within one year (UI/UX loop R129)
    expect(contractCards([{ ...contract, endAt: "2026-12-30T16:00:00Z" }], unit, NOW)[0]?.sub).toBe("k1aaaaaa · 1 Sept → 31 Dec 2026");
    const old = { ...contract, id: "k2bbbbbbbb", planType: "general", startAt: "2025-08-31T16:00:00Z", endAt: TEXT_2026_08_31T16_00_00Z };
    expect(contractCards([old, contract], unit, NOW, MS_TOKYO).map((c) => [c.name, c.period, c.status])).toStrictEqual([["Pelan RTO", "1 Sep 2026 → 1 Sep 2027", "Active"], ["Penyelenggaraan am", "1 Sep 2025 → 1 Sep 2026", "Expired"]]);
    expect(clientInvoiceRows([invoice], NOW).map((r) => [r.due, r.status, r.payable])).toStrictEqual([["Due 10 Sept 2026", "Overdue", true]]);
    const paid = { ...invoice, id: "i2", number: "INV-2026-08", dueAt: "2026-08-10T15:59:59Z", status: "paid" as const, paidAt: "2026-08-09T23:30:00Z" }; // paid 08:30 on 10 Aug in Tokyo
    expect(clientInvoiceRows([invoice, paid], NOW, MS_TOKYO).map((r) => r.due)).toStrictEqual(["Tarikh akhir 10 Sep 2026", "Tarikh akhir 10 Ogo 2026 · dibayar 10 Ogo 2026"]);
  });

  it("a contract is active from its first instant up to its end, and current contracts come first", () => {
    const statusAt = (at: string) => contractCards([contract], unit, new Date(at))[0]?.status;
    const [start, end] = [contract.startAt, contract.endAt].map((iso) => Date.parse(iso));
    expect([must(start) - 1, start, must(end) - 1, end].map((ms) => statusAt(new Date(must(ms)).toISOString()))).toStrictEqual(["Upcoming", "Active", "Active", "Expired"]);
    const upcoming = { ...contract, id: "k3", startAt: "2027-01-01T00:00:00Z", endAt: "2028-01-01T00:00:00Z" }, ended = { ...contract, id: "k4", startAt: "2025-01-01T00:00:00Z", endAt: "2026-01-01T00:00:00Z" };
    expect(contractCards([ended, upcoming, contract], unit, NOW).map((c) => c.status)).toStrictEqual(["Active", "Upcoming", "Expired"]);
  });

  it("times payments, restriction events and inquiries in the display time zone", () => {
    const p: ClientPayment = {
      id: "p1aaaaaaaa", version: 2, amountMinor: 12_000, currency: "MYR", invoiceId: "i1", method: "demo_credit_card", channel: "demo", status: "confirmed", paymentReference: "DEMO-PAY-1",
      confirmedAt: TEXT_2026_09_13T02_05_00Z, confirmationReason: null, createdAt: "2026-09-13T02:00:00Z", updatedAt: TEXT_2026_09_13T02_05_00Z,
    };
    expect(paymentLines([p]).map((l) => [l.label, l.at])).toStrictEqual([["p1aaaaaa · Credit card (demo)", "13 Sept 2026, 10:05 am MYT"]]);
    expect(paymentLines([{ ...p, method: null }], MS_TOKYO).map((l) => [l.label, l.at])).toStrictEqual([["p1aaaaaa · Pindahan bank (direkod oleh HQ)", "13 Sep 2026, 11:05 PG GMT+9"]]);
    expect(noticeTimeline(restriction, MS_TOKYO)).toStrictEqual([
      { time: "10 Sep 2026, 10:00 PG GMT+9", title: "Dijadualkan" }, { time: "11 Sep 2026, 10:00 PG GMT+9", title: "Dikenakan", tone: "warn" },
      { time: "13 Sep 2026, 11:05 PG GMT+9", title: "Pelepasan diminta selepas pembayaran" }, { time: "—", title: "Dilepaskan (hanya apabila setiap unit mengesahkan)", tone: "ok" },
    ]);
    expect(noticeTimeline(restriction)[2]).toStrictEqual({ time: "13 Sept 2026, 10:05 am MYT", title: "Release requested after payment" });
    expect(inquiryLines([{ id: "q1", version: 1, customerId: "c", invoiceId: "i1", restrictionId: null, subjectType: "payment", message: "Hi", state: "received", reply: null, createdAt: "2026-09-13T03:00:00Z" }], MS_TOKYO)
      .map((q) => [q.subject, q.at])).toStrictEqual([["Pembayaran", "13 Sep 2026, 12:00 PTG GMT+9"]]);
  });

  it("words the restriction notice per unit in Malay, never released before the unit confirms", () => {
    expect(restrictionNotice(restriction, unit)).toMatchObject({ label: "Release requested", policy: "Temperature limit — cooling setpoint ≥ 27 °C", units: "2 units in scope · Bedroom AC (Home A › 1F), Bedroom AC (Home A › 1F)", unitIds: restriction.unitIds }); // the restricted units by ID too (UI/UX loop R34)
    expect(restrictionNotice(restriction, unit, MS_TOKYO.t)).toMatchObject({ label: "Pelepasan diminta", policy: "Had suhu — suhu tetapan penyejukan ≥ 27 °C", units: "2 unit dalam skop · Bedroom AC (Home A › 1F), Bedroom AC (Home A › 1F)" });
    expect(noticeUnits(restriction, unit, commands, MS_TOKYO.t).map((u) => [u.apply, u.release, u.releaseTone, u.note, u.tone])).toStrictEqual([
      ["Dikenakan", "Pelepasan dihantar", "primary", "menunggu unit mengesahkan", "warn"], ["Keputusan tidak diketahui", "Pelepasan gagal", "crit", "unit di luar talian · arahan terakhir tamat tempoh", "unknown"],
    ]);
    const busy = { ...restriction, perUnit: [{ ...must(restriction.perUnit[0]), releaseState: "none" as const, releaseCommandIds: [], applyCommandIds: [], pendingReason: "device_operation_running" }] };
    expect([noticeUnits(busy, unit, commands)[0]?.note, noticeUnits(busy, unit, commands, MS_TOKYO.t)[0]?.note]).toStrictEqual(["the unit is busy with a device update", "unit sedang sibuk dengan kemas kini peranti"]);
    expect([policyText({ kind: "power_off" }), policyText({ kind: "power_off" }, MS_TOKYO.t)]).toStrictEqual(["Power off", "Matikan kuasa"]);
  });

  it("names how a payment was taken: the demo card, Stripe Checkout or HQ's recorded transfer (DEC-68)", () => {
    expect([
      paymentWay({ method: "demo_debit_card", channel: "demo" }),
      paymentWay({ method: null, channel: "stripe_checkout" }),
      paymentWay({ method: null, channel: "manual" }),
    ]).toStrictEqual(["Debit card (demo)", "Stripe Checkout", "Bank transfer (recorded by HQ)"]);
  });

  it("finds the open payment, and gives Pay back once the last attempt expired or failed (DEC-68)", () => {
    const failed = checkoutPayment("p1", "failed", "2026-09-13T01:00:00Z");
    const expired = checkoutPayment("p2", "expired", "2026-09-13T02:00:00Z");
    const open = checkoutPayment("p3", "initiated", "2026-09-13T03:00:00Z");
    expect(paymentPhase([])).toStrictEqual({ open: null, last: null });
    expect(paymentPhase([failed, expired])).toStrictEqual({ open: null, last: expired });
    expect(paymentPhase([open, failed, expired])).toStrictEqual({ open, last: open });
    expect(paymentPhase([failed, { ...open, status: "processing" }]).open?.id).toBe("p3");
  });

  it("maps the URL's status filter to invoices.list (overdue = overdueOnly, all = none)", () => {
    expect(statusFilters.map((f) => statusQuery(f))).toStrictEqual([{}, { status: "unpaid" }, { overdueOnly: true }, { status: "processing" }, { status: "paid" }]);
  });

  it("takes only an HTTPS Stripe Checkout address from the Core API (IR840)", () => {
    expect(checkoutStarts("https://checkout.stripe.com/c/pay/cs_test_a1")).toBe(true);
    // the address goes straight to location.assign, so a script, data or plain-http address never passes
    expect(["javascript:alert(1)", "data:text/html,x", "http://evil.example/x", "JAVASCRIPT:alert(1)", ""].map((u) => checkoutStarts(u))).toStrictEqual([false, false, false, false, false]);
  });

  it("writes the payment message preview in the recipient's language", () => {
    const inv = { number: "INV-2026-09", amount: "120.00 MYR", dueDate: "10 Sep 2026", status: "Overdue" as const };
    expect(previewText("email", inv)).toStrictEqual({ subject: "Payment reminder — INV-2026-09", body: "Hello, INV-2026-09 (120.00 MYR) was due on 10 Sep 2026. Pay with a demo card or view payment instructions in the app." });
    expect(previewText("whatsapp", { ...inv, status: "Unpaid" }, MS_TOKYO.t)).toStrictEqual({ subject: null, body: "Helo, INV-2026-09 (120.00 MYR) perlu dibayar pada 10 Sep 2026. Bayar dengan kad demo atau lihat arahan pembayaran dalam aplikasi." });
    expect(previewText("email", { ...inv, status: "Paid" }, MS_TOKYO.t)).toStrictEqual({ subject: "Pembayaran diterima — INV-2026-09", body: "Helo, INV-2026-09 (120.00 MYR) telah dibayar — terima kasih." });
  });
});

// the branches the mutation run found no test for (IR1010)
const nowhere = (): undefined => { /* a unit the list does not know */ };
describe("what the customer may do with an invoice and a restriction", () => {
  it("offers Pay for an unpaid or overdue invoice only, newest due first", () => {
    const rows = clientInvoiceRows([
      { ...invoice, id: "paid", dueAt: "2026-08-10T15:59:59Z", status: "paid", paidAt: "2026-08-09T02:00:00Z" },
      { ...invoice, id: "processing", dueAt: "2026-10-10T15:59:59Z", status: "processing" },
      { ...invoice, id: "overdue" },
      { ...invoice, id: "unpaid", dueAt: "2026-09-30T15:59:59Z" },
    ], NOW);
    expect(rows.map((r) => [r.id, r.status, r.payable])).toStrictEqual([
      ["processing", "Processing", false], ["unpaid", "Unpaid", true], ["overdue", "Overdue", true], ["paid", "Paid", false],
    ]);
    expect(rows.at(-1)?.due).toBe("Due 10 Aug 2026 · paid 9 Aug 2026");
  });

  it("dates a payment by its confirmation, else by its last change, newest first", () => {
    const confirmed = { ...checkoutPayment("p1aaaaaaaaa", "confirmed", "2026-09-13T01:00:00Z"), confirmedAt: "2026-09-13T04:00:00Z", updatedAt: "2026-09-13T05:00:00Z" };
    const open = { ...checkoutPayment("p2", "processing", "2026-09-13T02:00:00Z"), updatedAt: "2026-09-13T03:00:00Z" };
    expect(paymentLines([confirmed, open]).map((l) => [l.label, l.at])).toStrictEqual([
      ["p2 · Stripe Checkout", "13 Sept 2026, 11:00 am MYT"], ["p1aaaaaa · Stripe Checkout", "13 Sept 2026, 12:00 pm MYT"],
    ]);
  });

  it("waits for the unit only while its release command is on its way, and names an unknown unit by its ID", () => {
    const perUnit = must(restriction.perUnit[0]);
    const withRelease = (status: ApiCommand["status"]) => noticeUnits(
      { ...restriction, perUnit: [perUnit] }, nowhere, new Map([["c2", { id: "c2", delivery: "", requestedAt: "", failureCode: null, status }]]),
    )[0];
    const statuses: ApiCommand["status"][] = ["requested", "sent", "acknowledged", "failed"];
    expect(statuses.map((st) => withRelease(st)?.note)).toStrictEqual([
      "waiting for the unit to confirm", "waiting for the unit to confirm", "", "last command failed",
    ]);
    const released = noticeUnits({ ...restriction, perUnit: [{ ...perUnit, unitId: "u9876543210", releaseState: "released" }] }, nowhere, commands)[0];
    expect([released?.name, released?.release, released?.releaseTone, released?.tone, released?.note]).toStrictEqual(["u9876543", "Released", "ok", "ok", ""]);
    const sending = noticeUnits({ ...restriction, perUnit: [{ ...perUnit, applyState: "not_sent", releaseState: "none", releaseCommandIds: [], applyCommandIds: [] }] }, unit, commands)[0];
    expect([sending?.name, sending?.apply, sending?.release, sending?.tone]).toStrictEqual(["Bedroom AC · Home A › 1F", "Not sent yet", "", "primary"]);
  });

  it("shows the pending Released step until the restriction is released or cancelled", () => {
    const last = (state: ApiRestriction["state"]) => noticeTimeline({ ...restriction, state }).at(-1)?.title;
    const states: ApiRestriction["state"][] = ["applied", "release_requested", "released", "cancelled"];
    expect(states.map((st) => last(st))).toStrictEqual([
      "Released (only when every unit confirms)", "Released (only when every unit confirms)", "Release requested after payment", "Release requested after payment",
    ]);
    expect(noticeTimeline(restriction).map((e) => e.tone)).toStrictEqual([undefined, "warn", undefined, "ok"]);
    expect(restrictionNotice({ ...restriction, unitIds: ["u1"] }, nowhere).units).toBe("1 unit in scope · u1");
  });
});

/** An active owner who signed up, with the fields `over` changes. */
const owner = (id: string, over: Partial<ApiClientUser> = {}): ApiClientUser => ({
  id, version: 1, customerId: "c", membershipId: id, email: `${id}@x.com`, displayName: id, clientRole: "owner", status: "active", lastSignInAt: null,
  allowedChannels: ["inApp"], invitedAt: "2026-09-01T00:00:00Z", invitedByMembershipId: "hq", ...over,
});
describe("the customer's users in the display language (FR-C19, IR267)", () => {
  const users: ApiClientUser[] = [
    { id: "a", version: 1, customerId: "c", membershipId: "m1", email: OWNER_X_COM, displayName: "Aisyah", clientRole: "owner", status: "active", lastSignInAt: "2026-09-13T23:30:00Z", allowedChannels: ["inApp", "email"], invitedAt: "2026-09-01T00:00:00Z", invitedByMembershipId: "hq" },
    { id: "b", version: 1, customerId: "c", membershipId: null, email: "lim@x.com", displayName: null, clientRole: "member", status: "invited", lastSignInAt: null, allowedChannels: [], invitedAt: "2026-09-13T16:30:00Z", invitedByMembershipId: "m1" },
  ];

  it("keeps HQ's register in English and Kuala Lumpur and gives the owner their language and time zone", () => {
    expect(clientUserRows(users, (m) => (m === "m1" ? "you" : "HQ"), "m1").map((u) => [u.sub, u.lastSignIn, u.channels])).toStrictEqual([[OWNER_X_COM, "2026-09-14 07:30", "In-app · Email"], ["invited 2026-09-14 by you", "—", "—"]]);
    expect(clientUserRows(users, (m) => (m === "m1" ? MS_TOKYO.t("you") : "HQ"), "m1", MS_TOKYO).map((u) => [u.sub, u.lastSignIn, u.channels, u.lastOwner, u.you])).toStrictEqual([
      [OWNER_X_COM, "14 Sep 2026, 8:30 PG GMT+9", "Dalam aplikasi · E-mel", true, true], ["dijemput 14 Sep 2026 oleh anda", "—", "—", false, false],
    ]);
  });

  it("marks the last active owner, whom nobody may remove, and shows channels for active users only (IR1010)", () => {
    const rows = (us: ApiClientUser[]) => clientUserRows(us, () => "HQ").map((u) => [u.id, u.lastOwner]);
    expect(rows([owner("a"), owner("b")])).toStrictEqual([["a", false], ["b", false]]);
    expect(rows([owner("a"), owner("b", { status: "disabled" }), owner("c", { clientRole: "member" })])).toStrictEqual([["a", true], ["b", false], ["c", false]]);
    const disabled = clientUserRows([owner("d", { status: "disabled", revokedAt: "2026-09-12T00:00:00Z" }), owner("e", { allowedChannels: [] })], () => "HQ");
    expect(disabled.map((u) => [u.channels, u.revoked, u.you])).toStrictEqual([["—", true, false], ["—", false, false]]);
  });

  it("checks an invite address in either language", () => {
    expect([inviteError("bad", []), inviteError("lim@x.com", [{ email: "LIM@x.com" }], translator("ms")), inviteError("new@x.com", [])]).toStrictEqual(["A valid email address (up to 254 characters)", "Sudah menjadi pengguna pelanggan ini", undefined]);
    // 254 bytes, as clientUsers.save counts (len in Go)
    expect([inviteError(`${"a".repeat(248)}@x.com`, []), inviteError(`${"é".repeat(130)}@x.com`, [])]).toStrictEqual([undefined, "A valid email address (up to 254 characters)"]);
  });
});

describe("the overview's notice (DEC-90, IR610)", () => {
  const inv = (id: string, number: string, amountMinor: number) => ({ id, number, amountMinor, currency: "MYR" as const });
  const limit = { id: "r1", state: "applied" as const, policy: { kind: "temperature_limit" as const, minimumCoolingSetpoint: 24 }, unitIds: ["u1"], executeAfter: "2026-09-15T00:00:00Z" };
  it("names the overdue invoice and the restriction it caused, with where to act", () => {
    expect(dueNotice([inv("i1", "INV-202608-0001", 12_000)], { r: limit, invoiceId: "i1" })).toStrictEqual([
      { text: "Invoice INV-202608-0001 is overdue — 120.00 MYR", href: "/customer/payments/i1", link: "Pay now" },
      { text: "Cooling is limited to 24 °C or warmer on 1 unit until it is paid", href: "/customer/payments/i1?tab=restriction&restrictionId=r1", link: "View restriction details" },
    ]);
  });
  it("totals overdue invoices per currency, never across currencies (IR707)", () => {
    const mixed = [inv("i1", "INV-1", 12_000), { id: "i2", number: "INV-2", amountMinor: 5000, currency: "USD" as const }, inv("i3", "INV-3", 1000)];
    expect(dueNoticeOf(mixed, null)[0]?.text).toBe("3 invoices are overdue — 130.00 MYR + 50.00 USD in total");
  });
  it("counts several invoices, words a power-off and a scheduled restriction, and says nothing when all is paid", () => {
    const two = [inv("i1", "INV-1", 12_000), inv("i2", "INV-2", 3050)];
    expect(dueNotice(two, null)).toStrictEqual([{ text: "2 invoices are overdue — 150.50 MYR in total", href: "/customer/payments?status=overdue", link: "View invoices" }]);
    expect(dueNoticeOf(two, { r: { ...limit, policy: { kind: "power_off" }, unitIds: ["u1", "u2"] }, invoiceId: "i1" })[1]?.text).toBe("2 units are switched off until it is paid");
    expect(dueNoticeOf(two, { r: { ...limit, state: "scheduled" }, invoiceId: "i1" })[1]?.text).toBe("A restriction starts 15 Sept 2026, 8:00 am MYT unless it is paid — Temperature limit — cooling setpoint ≥ 24 °C");
    expect(dueNotice(two, { r: { ...limit, state: "released" }, invoiceId: "i1" })).toHaveLength(1); // a released restriction is not said
    expect(dueNotice([], { r: limit, invoiceId: "i1" })).toBeNull();
    expect(dueNoticeOf([inv("i1", "INV-1", 12_000)], { r: limit, invoiceId: "i1" }, MS_TOKYO).map((l) => l.link)).toStrictEqual(["Bayar sekarang", "Lihat butiran sekatan"]);
  });
});
