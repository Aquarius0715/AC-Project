// HQ billing (FR-A08, FR-A23, DATA_SOURCE=API): invoices, contracts, customers, inquiries and reminder recipients
// projected for the admin billing screen. Pure code shared by the Server Component and the client view. Texts in the
// display language (`t` / `i`, IR299): billing periods, due dates, billing months and pay dates are Kuala Lumpur business
// days written in the user's language; inquiries are instants in the display time zone.
import type { Currency } from "@ac/web/lib/contracts.gen";
import { EN, intlTag, showDate, showTime, translator, zonedInstant, zonedParts, type I18n, type Locale, type T } from "@ac/web/lib/i18n";
import { money } from "@ac/web/lib/money";
import { isAfter, isBefore } from "@ac/web/lib/order";
import { withoutYear } from "@ac/web/lib/text";
import { entryOf, lookup } from "@ac/web/lib/lookup";

/** A plan type as the screen words it (contracts, invoices, contract options) — never the API code (“rto”). */
export const planWord = (p: string, t: T = translator("en")) => {
  const words = new Map(Object.entries({ rto: t("RTO"), general: t("General"), energy: t("Energy"), environment: t("Environment") }));
  return words.get(p) ?? p; // a value the API adds before this table does
};

const PROCESSING = "processing";

const en = translator("en");
interface Range { from: string; to: string }
export interface ApiInvoice { id: string; version: number; number: string; amountMinor: number; currency: Currency; contractId: string; contractVersion: number; period: Range; dueAt: string; status: "unpaid" | "processing" | "paid"; paymentMethod: string | null; paymentStatus: string | null; paidAt: string | null }
export interface ApiPayment { id: string; version: number; amountMinor: number; currency: Currency; invoiceId: string; method: string | null; channel: "demo" | "stripe_checkout" | "manual"; status: "initiated" | "processing" | "confirmed" | "failed" | "expired"; paymentReference: string | null; confirmedAt: string | null; confirmationReason: string | null }
export type ApiInvoiceDetail = ApiInvoice & { paymentRefs: ApiPayment[]; restrictionIds: string[] };
export interface ApiContract { id: string; version: number; customerId: string; customerOrgId: string; unitIds: string[]; planType: string; startAt: string; endAt: string; priceMinor: number; currency: Currency; restrictionEligible: boolean }
export interface ApiCustomer { id: string; name: string; organizationId: string; status: string }
export interface ApiProperty { id: string; customerOrgId: string; name: string; archived: boolean }
export interface ApiInquiry { id: string; version: number; customerId: string; invoiceId: string | null; restrictionId: string | null; subjectType: "payment" | "restriction"; message: string; state: "received" | "answered"; reply: string | null; createdAt: string }
export interface ApiRecipient { id: string; role: string; displayLabel: string; allowedChannels: ("inApp" | "email" | "whatsapp")[] }

export type InvoiceStatus = "Unpaid" | "Overdue" | "Processing" | "Paid";
export interface InvoiceRow {
  id: string; version: number; number: string; amt: string; amountMinor: number; currency: Currency; meta: string; method: string; methodName: string; paymentState: string | null;
  st: InvoiceStatus; customerId: string; contractId: string; period: string; due: string;
}
export interface InvoiceDetail { id: string; version: number; processingPaymentId: string | null; processingPaymentVersion: number | null; payments: string[]; restrictionIds: string[]; manualAllowed: boolean }
export interface InquiryRow { id: string; version: number; cust: string; kind: string; at: string; text: string; state: "received" | "answered"; reply: string | null; invoiceId: string | null; restrictionId: string | null }
export interface ContractOption { id: string; version: number; label: string; priceMinor: number; currency: Currency }

export const KL = "Asia/Kuala_Lumpur";
/** A contract or invoice date — a Kuala Lumpur business day — in the user's language: “10 Sept 2026”. */
export const businessDay = (iso: string, locale: Locale = "en") => showDate(iso, { locale, timeZone: KL });
const plain = (s: string) => s.replaceAll(/[\u{A0}\u{2009}\u{202F}]/gu, " ");
/** The billing month of an invoice period in the user's language: “September 2026”. */
export const billingMonth = (iso: string, locale: Locale = "en") => plain(new Date(iso).toLocaleDateString(intlTag(locale), { timeZone: KL, month: "long", year: "numeric" }));
/** A YYYY-MM payout period in the user's language: “Sept 2026”. */
const periodName = (p: string, locale: Locale) =>
  /^\d{4}-\d{2}$/.test(p) ? plain(new Date(`${p}-15T00:00:00Z`).toLocaleDateString(intlTag(locale), { month: "short", year: "numeric", timeZone: "UTC" })) : p;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const nextMonth = (ym: string) => {
  const [y = 0, m = 1] = ym.split("-").map(Number);
  return m === 12 ? `${String(y + 1)}-01` : `${String(y)}-${String(m + 1).padStart(2, "0")}`;
};
/** The billing months of the URL (`from` / `to`, YYYY-MM, Kuala Lumpur months, IR299, IR321) as invoices.list filters
on the period start: [the first day of `from`, the first day of the month after `to`). A malformed month is dropped,
and a reversed range drops both. */
export function billingMonths(fromM?: string, toM?: string): { from?: string; to?: string; filters: { from?: string; to?: string } } {
  const from = fromM && MONTH.test(fromM) ? fromM : undefined, to = toM && MONTH.test(toM) ? toM : undefined;
  if (from && to && isAfter(from, to)) return { filters: {} };
  return {
    ...(from && { from }), ...(to && { to }),
    filters: { ...(from && { from: zonedInstant(`${from}-01`, "00:00", KL) }), ...(to && { to: zonedInstant(`${nextMonth(to)}-01`, "00:00", KL) }) },
  };
}
/** The billing months in the user's language: “Aug – Sept 2026”, “from Aug 2026”, “until Sept 2026”; null without any. */
export function monthsText(from: string | undefined, to: string | undefined, i: I18n = EN): string | null {
  const name = (m: string) => periodName(m, i.display.locale);
  if (from && to) return from === to ? name(from) : i.t("{from} – {to}", { from: from.slice(0, 4) === to.slice(0, 4) ? withoutYear(name(from)) : name(from), to: name(to) });
  if (from) return i.t("from {month}", { month: name(from) });
  if (to) return i.t("until {month}", { month: name(to) });
  return null;
}
export { money } from "@ac/web/lib/money";

/** An amount with its sign: + for an addition, a minus sign for a deduction. */
const signedMoney = (minor: number, currency: string) => `${minor > 0 ? "+" : "−"}${money(Math.abs(minor), currency)}`;
const methodName = (m: string | null, t: T) => {
  if (m === "demo_credit_card") return t("Credit card");
  if (m === "demo_debit_card") return t("Debit card");
  return m;
};
/** The channel of a payment taken on Stripe's hosted page (DEC-68). */
const STRIPE_CHECKOUT = "stripe_checkout";
/** A payment's status as the screen words it; another code stays as it is. */
export const paymentWord = (s: string, t: T = en) => {
  const words = new Map(Object.entries({ initiated: t("initiated"), processing: t(PROCESSING), confirmed: t("confirmed"), failed: t("failed"), expired: t("expired") }));
  return words.get(s) ?? s; // a value the API adds before this table does
};

/** Invoice state for HQ: unpaid past its due date is overdue (IR04). */
export function invoiceStatus(i: Pick<ApiInvoice, "status" | "dueAt">, now: Date): InvoiceStatus {
  if (i.status === "paid") return "Paid";
  if (i.status === PROCESSING) return "Processing";
  return Date.parse(i.dueAt) < now.getTime() ? "Overdue" : "Unpaid";
}

export function invoiceRows(invoices: ApiInvoice[], contracts: ApiContract[], customers: ApiCustomer[], now: Date, i18n: I18n = EN): InvoiceRow[] {
  const { t, display: { locale } } = i18n;
  const contract = new Map(contracts.map((c) => [c.id, c]));
  const customer = new Map(customers.map((c) => [c.id, c.name]));
  return invoices.map((i) => {
    const k = contract.get(i.contractId);
    const st = invoiceStatus(i, now);
    // the method is read-only and "Not selected" when null — a manual payment never invents one (DD-A08)
    const name = methodName(i.paymentMethod, t) ?? t("Method not selected");
    const paymentState = i.paymentStatus ? paymentWord(i.paymentStatus, t) : null;
    return {
      id: i.id,
      version: i.version,
      number: i.number,
      amt: money(i.amountMinor, i.currency),
      amountMinor: i.amountMinor,
      currency: i.currency,
      meta: `${(k && customer.get(k.customerId)) ?? t("customer")} · ${k ? t("{plan} contract v{version}", { plan: planWord(k.planType, t), version: i.contractVersion }) : i.contractId} · ${billingMonth(i.period.from, locale)}`,
      method: paymentState ? `${name} · ${paymentState}` : name,
      methodName: name,
      customerId: k?.customerId ?? "",
      contractId: i.contractId,
      period: `${businessDay(i.period.from, locale)} → ${businessDay(i.period.to, locale)}`,
      due: businessDay(i.dueAt, locale),
      paymentState,
      st,
    };
  });
}

/** Totals per currency of the given statuses (never converted, FR-A08). */
export function totals(rows: InvoiceRow[], statuses: InvoiceStatus[]): string {
  const by = new Map<string, number>();
  for (const r of rows) if (statuses.includes(r.st)) by.set(r.currency, (by.get(r.currency) ?? 0) + r.amountMinor);
  // nothing in these statuses: zero in the scope's currencies, so the tile reads like its neighbours (UI/UX loop R81)
  if (by.size === 0) for (const r of rows) by.set(r.currency, 0);
  return by.size === 0 ? "0.00" : [...by].map(([c, m]) => money(m, c)).join(" · ");
}

export function invoiceDetail(d: ApiInvoiceDetail, t: T = en): InvoiceDetail {
  // HQ confirms a processing demo payment by hand; a Stripe one is confirmed only by its webhook (DEC-68, IR827)
  const processing = d.paymentRefs.find((p) => p.status === PROCESSING && p.channel !== STRIPE_CHECKOUT);
  return {
    id: d.id, version: d.version, processingPaymentId: processing?.id ?? null, processingPaymentVersion: processing?.version ?? null,
    payments: d.paymentRefs.map((p) => {
      return [
        methodName(p.method, t) ?? t(p.channel === STRIPE_CHECKOUT ? "Stripe Checkout" : "No method (recorded by HQ)"), paymentWord(p.status, t), p.paymentReference && t("ref {ref}", { ref: p.paymentReference }),
        p.confirmationReason && t("reason “{reason}”", { reason: p.confirmationReason }),
      ].filter(Boolean).join(" · ");
    }),
    restrictionIds: d.restrictionIds,
    // payments.recordManual: refused while a payment is started, processing or confirmed; a failed one does not stop it (IR447)
    manualAllowed: d.paymentRefs.every((p) => !(p.status === "initiated" || p.status === PROCESSING || p.status === "confirmed")),
  };
}

/** Inquiries, received first: the subject in the display language and the time received in the display time zone. */
export function inquiryRows(inquiries: ApiInquiry[], customers: ApiCustomer[], i: I18n = EN): InquiryRow[] {
  const { t } = i;
  const customer = new Map(customers.map((c) => [c.id, c.name]));
  return [...inquiries].toSorted((a, b) => Number(b.state === "received") - Number(a.state === "received") || b.createdAt.localeCompare(a.createdAt)).map((q) => {
    return {
      id: q.id, version: q.version, cust: customer.get(q.customerId) ?? t("customer"), kind: t(q.subjectType === "payment" ? "Payment" : "Cooling restriction"), at: showTime(q.createdAt, i.display),
      text: `“${q.message}”`, state: q.state, reply: q.reply, invoiceId: q.invoiceId, restrictionId: q.restrictionId,
    };
  });
}

export function contractOptions(contracts: ApiContract[], customers: ApiCustomer[], t: T = en): ContractOption[] {
  const customer = new Map(customers.map((c) => [c.id, c.name]));
  return contracts.map((k) => ({ id: k.id, version: k.version, label: `${customer.get(k.customerId) ?? t("customer")} · ${planWord(k.planType, t)} · ${money(k.priceMinor, k.currency)}`, priceMinor: k.priceMinor, currency: k.currency }));
}

/** PayoutStatement of service-contracts.ts. */
export interface ApiStatement {
  id: string; version: number; contractorOrgId: string; period: string; status: "draft" | "approved" | "paid"; currency: string; grossMinor: number; deductionsMinor: number; netMinor: number; payDate: string;
  lines: { id: string; jobId: string; workType: string; acceptedAt: string | null; amountMinor: number; kind: "charge" | "deduction" | "adjustment"; note: string | null }[];
  queries: { id: string; lineId: string; topic: string; message: string; state: "open" | "answered" | "adjusted"; reply: string | null; adjustmentMinor: number | null }[];
  approvedByMembershipId: string | null; paidAt: string | null;
}
export interface ApiOrganization { id: string; name: string; kind: string }
export interface StatementRow {
  id: string; version: number; contractor: string; period: string; status: "Draft" | "Approved" | "Paid"; jobs: number; net: string;
  /** the status with its date: “Approved · pays 15 Oct 2026”, “Paid 15 Sept 2026” (Kuala Lumpur days, IR322) */
  statusText: string; queryCount: number; openQueries: number;
}
/** A statement's status, a line's kind, a question's topic and state as the screen words them. */
export const statementWord = (s: StatementRow["status"], t: T = en) => {
  const words: Partial<Record<StatementRow["status"], string>> = { Draft: t("Draft"), Approved: t("Approved"), Paid: t("Paid") };
  return lookup(words, s) ?? s; // a value the API adds before this table does
};
export type StatementDetail = StatementRow & {
  gross: string; deductions: string; payDate: string; payable: boolean; approvedBy: string | null; paidAt: string | null;
  lines: { id: string; job: string; work: string; kind: string; amount: string; note: string }[];
  queries: { id: string; line: string; topic: string; message: string; state: string; open: boolean; reply: string | null; adjustment: string | null }[];
};
const statusLabel = { draft: "Draft", approved: "Approved", paid: "Paid" } as const;

export function statementRows(statements: ApiStatement[], orgs: ApiOrganization[], i: I18n = EN): StatementRow[] {
  const org = new Map(orgs.map((o) => [o.id, o.name]));
  const day = (iso: string) => businessDay(iso, i.display.locale);
  const statusText = (s: ApiStatement) => {
    if (s.status === "approved") return i.t("Approved · pays {date}", { date: day(s.payDate) });
    if (s.status !== "paid") return i.t("Draft");
    return s.paidAt ? i.t("Paid {date}", { date: day(s.paidAt) }) : i.t("Paid");
  };
  return [...statements].toSorted((a, b) => b.period.localeCompare(a.period) || a.contractorOrgId.localeCompare(b.contractorOrgId)).map((s) => {
    return {
      id: s.id, version: s.version, contractor: org.get(s.contractorOrgId) ?? i.t("contractor"), period: periodName(s.period, i.display.locale), status: entryOf(statusLabel, s.status),
      // the jobs paid, as the contractor counts them: a deduction or an adjustment names a job paid before
      jobs: new Set(s.lines.filter((l) => l.kind === "charge").map((l) => l.jobId)).size, net: money(s.netMinor, s.currency),
      statusText: statusText(s),
      queryCount: s.queries.length, openQueries: s.queries.filter((q) => q.state === "open").length,
    };
  });
}
/** The last month that has ended in Kuala Lumpur (YYYY-MM): payout drafts are generated for ended months only. */
export function lastClosedMonth(now: Date): string {
  const [y = 0, m = 1] = zonedParts(now.toISOString(), KL).date.slice(0, 7).split("-").map(Number);
  return m === 1 ? `${String(y - 1)}-12` : `${String(y)}-${String(m - 1).padStart(2, "0")}`;
}

/** The statement detail; `payable` is whether its pay date has come in Kuala Lumpur (approved → paid only on or after
it, as payouts.decide checks). The pay date is a Kuala Lumpur business day. `names` are the members' names, for who approved it. */
export function statementDetail(s: ApiStatement, orgs: ApiOrganization[], now: Date, i: I18n = EN, names = new Map<string, string>()): StatementDetail {
  const { t } = i;
  const [row] = statementRows([s], orgs, i);
  if (!row) throw new Error("a statement has its row");
  const line = new Map(s.lines.map((l) => [l.id, l]));
  const work: Record<string, string> = { periodic_inspection: t("Periodic inspection"), repair_base: t("Repair"), emergency: t("Emergency call-out"), rework_deduction: t("Rework deduction") };
  const kind: Record<string, string> = { charge: t("charge"), deduction: t("deduction"), adjustment: t("adjustment") };
  const topic: Record<string, string> = { amount: t("Amount"), deduction: t("Deduction"), missing_job: t("Missing job"), other: t("Other") };
  const state: Record<string, string> = { open: t("open"), answered: t("answered"), adjusted: t("adjusted") };
  return {
    ...row, gross: money(s.grossMinor, s.currency), deductions: money(s.deductionsMinor, s.currency), payDate: businessDay(s.payDate, i.display.locale), payable: !isBefore(zonedParts(now.toISOString(), KL).date, zonedParts(s.payDate, KL).date),
    approvedBy: s.approvedByMembershipId ? names.get(s.approvedByMembershipId) ?? s.approvedByMembershipId.slice(0, 8) : null, paidAt: s.paidAt ? businessDay(s.paidAt, i.display.locale) : null,
    lines: s.lines.map((l) => ({ id: l.id, job: l.jobId, work: lookup(work, l.workType) ?? l.workType, kind: lookup(kind, l.kind) ?? l.kind, amount: l.kind === "deduction" ? `−${money(l.amountMinor, s.currency)}` : money(l.amountMinor, s.currency), note: l.note ?? "" })), // a minus sign, as on the adjustments
    queries: s.queries.map((q) => {
      return {
        id: q.id, line: line.get(q.lineId)?.jobId ?? q.lineId, topic: lookup(topic, q.topic) ?? q.topic, message: q.message, state: lookup(state, q.state) ?? q.state, open: q.state === "open", reply: q.reply,
        adjustment: q.adjustmentMinor === null ? null : signedMoney(q.adjustmentMinor, s.currency),
      };
    }),
  };
}
