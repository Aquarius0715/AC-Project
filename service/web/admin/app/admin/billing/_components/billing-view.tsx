"use client";
const PROCESSING = "Processing";
const CUSTOMER_INQUIRIES = "Customer inquiries";
const GENERATE_DRAFTS = "Generate drafts";
const CUSTOMER_B = "customer-b";
const CUSTOMER_A = "customer-a";
const AUG_PERIOD = "2026-08-01 → 2026-09-01";
const AUG_DUE = "2026-09-10";
const CONTRACT_RTO_A = "contract-rto-a";
const INVOICE_OVERDUE_A = "invoice-overdue-a";
const NO_METHOD = "Method not selected";

import { anySet } from "@ac/web/lib/filters";
import { byName } from "@ac/web/lib/text";
import { isNone } from "@ac/web/lib/isNone";
import Link from "next/link";
import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ContractorPayouts } from "@ac/web/components/Features";
import { Badge, Banner, Btn, Card, DataTable, EmptyState, Field, Input, ListRow, Modal, Page, Select, SummaryList, Tabs, Textarea, useToast, Plain } from "@ac/web/components/ui";
import { useI18n } from "@ac/web/components/I18n";
import type { T } from "@ac/web/lib/i18n";
import { useUrlTab } from "@ac/web/lib/useUrlTab";
import { actionMessage } from "@ac/web/lib/actionMessage";
import { money } from "@ac/web/lib/money";
import { KL, monthsText, statementWord, totals, type ApiRecipient, type ContractOption, type InquiryRow, type InvoiceDetail, type InvoiceRow, type InvoiceStatus, type StatementDetail, type StatementRow } from "@ac/web/lib/billing";
import { previewText } from "@ac/web/lib/clientBilling";
import type { Channel } from "@ac/web/lib/contracts.gen";
import {
  answerInquiry, confirmCardPayment, createInvoice, generatePayouts, previewReminder, recordManualPayment, resolvePayoutQuery, sendReminder, transitionStatement, type ActionResult,
} from "../actions";
import { Icon } from "@ac/web/components/Icon";
import type { NonEmpty } from "@ac/web/lib/lists";
import { oneOf } from "@ac/web/lib/oneOf";
import { filled } from "@ac/web/lib/filled";
import { entryOf } from "@ac/web/lib/lookup";
import { isAfter, isBefore } from "@ac/web/lib/order";
import { useRefreshThen } from "@ac/web/lib/useRefreshThen";
import { reached } from "@ac/web/lib/unreachable";

/** A recipient's role in words (IR499). */
const ROLE_WORD: Record<string, string> = { client: "Client", admin: "Admin", contractor: "Contractor", technician: "Technician" };

type Tab = "invoices" | "inquiries" | "payouts";
export interface BillingLive {
  /** a restriction's link is shown only to a role that can open the Restrictions screen */
  canOpenRestrictions: boolean;
  tab: Tab; scope: { customerId?: string; propertyId?: string; contractId?: string; overdueOnly: boolean; from?: string; to?: string };
  /** the billing months of the scope in words (Kuala Lumpur months), null without a period */
  months: string | null;
  rows: InvoiceRow[]; contracts: ContractOption[]; inquiries: InquiryRow[];
  customers: { id: string; name: string }[]; properties: { id: string; name: string; customerId: string }[]; contractsOfCustomer: { id: string; customerId: string }[];
  selectedInvoice?: InvoiceDetail; recipients?: ApiRecipient[]; selectedInquiryId?: string; statements?: StatementRow[]; statement?: StatementDetail;
  /** the payouts tab's filters (URL keys period, contractorOrgId, status) and the last month that has ended (IR322) */
  payouts?: { period?: string; contractorOrgId?: string; status?: "draft" | "approved" | "paid"; contractors: { id: string; name: string }[]; lastClosed: string };
  /** a statementId the filtered list does not hold */
  statementMissing?: boolean;
}

const channelIds = ["inApp", "email", "whatsapp"] as const satisfies readonly Channel[];
const row = (r: Omit<InvoiceRow, "methodName" | "paymentState">): InvoiceRow => ({ ...r, methodName: r.method.split(" · ", 1)[0] ?? r.method, paymentState: r.method.split(" · ", 2)[1] ?? null });
const seed: NonEmpty<InvoiceRow> = [
  row({ id: "invoice-general-b", number: "invoice-general-b", version: 1, amt: "50.00 MYR", amountMinor: 5000, currency: "MYR", meta: "customer-b · contract-general-b · Aug 2026", method: "Debit card · failed", st: "Unpaid", customerId: CUSTOMER_B, contractId: "contract-general-b", period: AUG_PERIOD, due: AUG_DUE }),
  row({ id: "invoice-jul-a", number: "invoice-jul-a", version: 1, amt: "120.00 MYR", amountMinor: 12_000, currency: "MYR", meta: "customer-a · contract-rto-a v1 · Jul 2026", method: "Method not selected · confirmed", st: "Paid", customerId: CUSTOMER_A, contractId: CONTRACT_RTO_A, period: "2026-07-01 → 2026-08-01", due: "2026-08-10" }),
  row({ id: INVOICE_OVERDUE_A, number: INVOICE_OVERDUE_A, version: 1, amt: "120.00 MYR", amountMinor: 12_000, currency: "MYR", meta: "customer-a · contract-rto-a v1 · Aug 2026", method: NO_METHOD, st: "Overdue", customerId: CUSTOMER_A, contractId: CONTRACT_RTO_A, period: AUG_PERIOD, due: AUG_DUE }),
  row({ id: "invoice-overdue-b", number: "invoice-overdue-b", version: 1, amt: "85.00 MYR", amountMinor: 8500, currency: "MYR", meta: "customer-b · contract-rto-b v1 · Aug 2026", method: "Credit card · processing", st: PROCESSING, customerId: CUSTOMER_B, contractId: "contract-rto-b", period: AUG_PERIOD, due: AUG_DUE }),
  row({ id: "invoice-sep-a", number: "invoice-sep-a", version: 1, amt: "50.00 MYR", amountMinor: 5000, currency: "MYR", meta: "customer-a · contract-general-a v1 · Sep 2026", method: NO_METHOD, st: "Unpaid", customerId: CUSTOMER_A, contractId: "contract-general-a", period: "2026-09-01 → 2026-10-01", due: "2026-10-10" }),
];
const seedInquiries: NonEmpty<InquiryRow> = [
  { id: "inquiry-a-01", version: 1, cust: CUSTOMER_A, kind: "payment", at: "09-21", text: "“I paid by bank transfer on 20 Sep — why is cooling still limited?”", state: "received", reply: null, invoiceId: INVOICE_OVERDUE_A, restrictionId: "restriction-limited-a" },
  { id: "inquiry-b-02", version: 1, cust: CUSTOMER_B, kind: "billing", at: "09-19", text: "“Please resend the August invoice.”", state: "received", reply: null, invoiceId: null, restrictionId: null },
];
const seedContracts: ContractOption[] = [{ id: CONTRACT_RTO_A, version: 1, label: "customer-a · rto · 120.00 MYR", priceMinor: 12_000, currency: "MYR" }, { id: "contract-general-a", version: 1, label: "customer-a · general · 50.00 MYR", priceMinor: 5000, currency: "MYR" }];
const INVOICE_TONE = new Map<InvoiceStatus, "ok" | "crit" | "primary">([["Paid", "ok"], ["Overdue", "crit"], [PROCESSING, "primary"]]);
const tone = (s: InvoiceStatus) => INVOICE_TONE.get(s) ?? "warn";
/** The payment line of an invoice: paid, processing, the recorded payment's state, or none yet. */
function paymentState(st: InvoiceStatus, hasPayment: boolean, state: string | null | undefined, t: T): string {
  if (st === "Paid") return t("Paid");
  if (st === PROCESSING) return t("Processing — confirm to settle");
  return hasPayment ? state ?? "—" : t("— no payment yet");
}
const INQUIRY_TAB = new Map([["received", "Received"], ["answered", "Answered"]]);
const STATEMENT_WORD = new Map<string, "Draft" | "Approved" | "Paid">([["draft", "Draft"], ["approved", "Approved"], ["paid", "Paid"]]);
const STATEMENT_TONE = new Map<string, "ok" | "muted">([["Paid", "ok"], ["Draft", "muted"]]);
const statementTone = (s: string) => STATEMENT_TONE.get(s) ?? "primary";
const noReminder = { recipient: "", channel: "email", reason: "", preview: "" };

/** HQ billing: invoices, inquiries and contractor payouts. `live` comes from the Server Component in API mode (the
scope and selection live in the URL; writes are Server Actions that re-render the route); the demo keeps fixtures.
Texts in the display language; billing periods, due dates and pay dates are Kuala Lumpur days, named so when the
display time zone is another one, and HQ types them as Kuala Lumpur days (IR299). */
type Inquiry = BillingLive["inquiries"][number];
type InquiryState = "all" | "received" | "answered";

interface InquiriesPanelProps {
  inquiries: Inquiry[]; iqState: InquiryState; setIqState: (s: InquiryState) => void; iqShown: Inquiry[]; iq: Inquiry | null; iqInvoice: string | null;
  openInquiry: (id: string) => void; openInvoice: (id: string) => void; reply: string; setReply: (s: string) => void; tried: boolean; setTried: (b: boolean) => void;
  pending: boolean; act: Act; invoiceLabel: (id: string) => string; live: BillingLive | undefined; toast: ReturnType<typeof useToast>;
}

/** The inquiries tab: the customers' questions about invoices and the HQ reply. */
function InquiriesPanel({ inquiries, iqState, setIqState, iqShown, iq, iqInvoice, openInquiry, openInvoice, reply, setReply, tried, setTried, pending, act, invoiceLabel, live, toast }: Readonly<InquiriesPanelProps>) {
  const { t } = useI18n();
  return inquiries.length === 0 ? <Card title={t(CUSTOMER_INQUIRIES)}><EmptyState title={t("No inquiries")}>{t("Customers have not sent any inquiry.")}</EmptyState></Card> : (
    <>
      <Tabs value={iqState} onChange={setIqState} tabs={(["all", "received", "answered"] as const).map((k) => ({ id: k, label: t(k === "all" ? "All" : INQUIRY_TAB.get(k) ?? k), count: k === "all" ? inquiries.length : inquiries.filter((x) => x.state === k).length }))} />
      <div className="split-rev">
        <Card title={t(CUSTOMER_INQUIRIES)} className="self-start">{iqShown.length === 0 ? <EmptyState title={t(iqState === "received" ? "No received inquiries" : "No answered inquiries")}>{t("Choose another state.")}</EmptyState> : <div className="flex flex-col gap-2">{iqShown.map((x) => <ListRow key={x.id} selected={iq?.id === x.id} onClick={() => { openInquiry(x.id); }}><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><b className="truncate text-[13px]">{x.text}</b>{x.state === "answered" ? <Badge tone="ok">{t("Answered")}</Badge> : <Badge tone="warn">{t("Received")}</Badge>}</div><div className="text-[11px] text-muted-foreground">{x.kind} · {x.cust} · {x.at}</div></div></ListRow>)}</div>}</Card>
        {iq && (
          <Card title={t("{kind} inquiry · {customer}", { kind: iq.kind, customer: iq.cust })} sub={t("received {time}", { time: iq.at })}>
            <p className="rounded-xl bg-surface2 p-3 text-[13px]">{iq.text}</p>
            <SummaryList items={[[t("Invoice"), iqInvoice ? <Plain touch key="i" className="font-semibold text-primary" onClick={() => { openInvoice(iqInvoice); }}>{invoiceLabel(iqInvoice)} <Icon name="arrowRight" /></Plain> : "—"], [t("Restriction"), restrictionCell(iq.restrictionId, !!live)]]} />
            {iq.reply ? <p className="mt-3 text-[13px]"><b>{t("Reply:")}</b> {iq.reply}</p> : <>
              <div className="mt-3"><Field label={t("Reply (in-app only)")} error={tried && !reply.trim() ? t("A reply is required") : undefined}><Textarea value={reply} onChange={(e) => { setReply(e.target.value); }} maxLength={2000} /></Field></div>
              <p className="mt-1 text-[11px] text-muted-foreground">{t("A reply never changes invoices or restrictions.")}</p>
              <div className="mt-2 flex justify-end"><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (!reply.trim()) { return; } if (!live) { toast(t("Reply recorded in-app")); return; } act(() => answerInquiry(iq.id, iq.version, reply.trim()), t("Reply sent in-app"), () => { setReply(""); setTried(false); }); }}>{t("Send reply")}</Btn></div>
            </>}
          </Card>
        )}
      </div>
    </>
  );
}

type Reminder = typeof noReminder;

interface ReminderCardProps {
  live: BillingLive | undefined; recipients: ApiRecipient[]; recipient: ApiRecipient | undefined; reminder: Reminder; setReminder: (r: Reminder) => void;
  channel: string; channels: string[]; channelName: (c: string) => string; message: ReturnType<typeof previewText> | null | undefined; pending: boolean;
  onPreview: () => void; onSend: () => void;
}

/** Why Preview / Send reminder cannot be pressed yet, said beside them (UI/UX loop R56): a reason first, then (in API
mode) a preview, since Send uses the previewed text. Null once Send can be pressed. */
const hintText = (hint: string | null, t: (s: string) => string) => (hint ? t(hint) : null);
function reminderHint(live: boolean, reminder: { reason: string; preview: string }): string | null {
  if (!reminder.reason.trim()) return "Enter a reason to preview and send the reminder.";
  return live && !reminder.preview ? "Preview the message first: Send uses the previewed text." : null;
}

/** The payment reminder of an overdue invoice: recipient, channel, reason, the preview and the buttons. */
function ReminderCard({ live, recipients, recipient, reminder, setReminder, channel, channels, channelName, message, pending, onPreview, onSend }: Readonly<ReminderCardProps>) {
  const { t } = useI18n();
  return (
      <Card title={t("Payment reminder")} sub={t("Only overdue unpaid invoices can be reminded. If payment arrives first, the reminder is stopped. Delivery is simulated.")}>
        {live && recipients.length === 0 ? <p className="text-xs text-muted-foreground">{t("No client of this customer can receive the reminder.")}</p> : <>
          <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}><Field label={t("Recipient")}>{live ? <Select value={recipient?.id ?? ""} onChange={(e) => { setReminder({ ...reminder, recipient: e.target.value, preview: "" }); }}>{recipients.map((r) => <option key={r.id} value={r.id}>{r.displayLabel} · {t(ROLE_WORD[r.role] ?? r.role)}</option>)}</Select> : <Select><option>customer-a · Client</option></Select>}</Field><Field label={t("Channel")}><Select value={channel} onChange={(e) => { setReminder({ ...reminder, channel: e.target.value, preview: "" }); }}>{channels.map((c) => <option key={c} value={c}>{channelName(c)}</option>)}</Select></Field></div>
          <Field label={t("Reason · e.g. “2nd reminder after due date”")}><Input value={reminder.reason} onChange={(e) => { setReminder({ ...reminder, reason: e.target.value, preview: "" }); }} /></Field>
          {message && <div className="my-3 rounded-xl bg-surface2 p-3 text-xs"><b>{t("Preview · {channel}", { channel: channelName(channel) })}</b> <span className="text-muted-foreground">{t("nothing is sent yet")}</span><br />{message.subject && <><b>{message.subject}</b><br /></>}{message.body}</div>}
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2"><p aria-live="polite" className="mr-auto text-xs text-muted-foreground">{hintText(reminderHint(!!live, reminder), t)}</p>{live && <Btn disabled={pending || !reminder.reason.trim()} onClick={onPreview}>{t("Preview")}</Btn>}<Btn variant="primary" disabled={pending || !reminder.reason.trim() || (live && !reminder.preview)} onClick={onSend}>{t("Send reminder")}</Btn></div>
        </>}
      </Card>
  );
}

interface NewInvoice { contractId: string; from: string; to: string; dueAt: string }

/** The scope filters of the invoices tab: customer, property, contract, billing months, overdue only. */
function ScopeBar({ live, nav }: Readonly<{ live: BillingLive; nav: (patch: Record<string, string | null>) => void }>) {
  const { t } = useI18n();
  const scopeProps = live.properties.filter((p) => !live.scope.customerId || p.customerId === live.scope.customerId).toSorted(byName);
  const scopeContracts = live.contractsOfCustomer.filter((k) => !live.scope.customerId || k.customerId === live.scope.customerId);
  const { contracts } = live;
  return (
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("Customer")}><Select value={live.scope.customerId ?? ""} onChange={(e) => { nav({ customerId: e.target.value || null, propertyId: null, contractId: null, invoiceId: null }); }}><option value="">{t("All customers")}</option>{live.customers.toSorted(byName).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label={t("Property")}><Select value={live.scope.propertyId ?? ""} onChange={(e) => { nav({ propertyId: e.target.value || null, invoiceId: null }); }}><option value="">{t("All properties")}</option>{scopeProps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label={t("Contract")}><Select value={live.scope.contractId ?? ""} onChange={(e) => { nav({ contractId: e.target.value || null, invoiceId: null }); }}><option value="">{t("All contracts")}</option>{scopeContracts.map((k) => <option key={k.id} value={k.id}>{contracts.find((c) => c.id === k.id)?.label ?? k.id}</option>)}</Select></Field>
        <BillingMonths from={live.scope.from} to={live.scope.to} onChange={(from, to) => { nav({ from, to, invoiceId: null }); }} />
        {live.scope.overdueOnly && <Btn size="sm" onClick={() => { nav({ overdueOnly: null, invoiceId: null }); }} aria-label={t("Overdue only — show all invoices")}>{t("Overdue only")} <Icon name="close" /></Btn>}
      </div>
  );
}

interface CreateInvoiceModalProps {
  open: boolean; close: () => void; create: () => void; pending: boolean; tried: boolean;
  nw: NewInvoice; setNw: (n: NewInvoice) => void; contract: ContractOption | undefined; contracts: ContractOption[];
}

/** The create-invoice dialog: the contract, the billing period and the due date. */
function CreateInvoiceModal({ open, close, create, pending, tried, nw, setNw, contract, contracts }: Readonly<CreateInvoiceModalProps>) {
  const { t } = useI18n();
  return (
    <Modal open={open} onClose={close} title={t("Create invoice")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={create}>{t("Create")}</Btn></>}>
      <Field label={t("Contract")}><Select value={contract?.id ?? ""} onChange={(e) => { setNw({ ...nw, contractId: e.target.value }); }}>{contracts.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</Select></Field>
      <div className="grid-fluid" style={{ ["--min" as string]: "150px" }}><Field label={t("Billing period start")} error={tried && !nw.from ? t("Required") : undefined}><Input type="date" value={nw.from} onChange={(e) => { setNw({ ...nw, from: e.target.value }); }} /></Field><Field label={t("Billing period end")} error={tried && (!nw.to || !isBefore(nw.from, nw.to)) ? t("After the start") : undefined}><Input type="date" value={nw.to} onChange={(e) => { setNw({ ...nw, to: e.target.value }); }} /></Field><Field label={t("Due date")} error={tried && !nw.dueAt ? t("Required") : undefined}><Input type="date" value={nw.dueAt} onChange={(e) => { setNw({ ...nw, dueAt: e.target.value }); }} /></Field></div>
      <p className="text-xs text-muted-foreground">{t("Dates are Kuala Lumpur days ({zone}).", { zone: KL })}</p>
      {contract && <p className="text-xs text-muted-foreground">{t("Amount from the contract version: {amount}", { amount: money(contract.priceMinor, contract.currency) })}</p>}
    </Modal>
  );
}

interface PaymentFields { amount: string; ref: string; reason: string; paidAt: string }

interface PaymentModalProps {
  modal: "create" | "manual" | "confirm" | null; close: () => void; onRecord: () => void; pending: boolean; tried: boolean; live: BillingLive | undefined;
  sel: InvoiceRow | null; m: PaymentFields; setM: (m: PaymentFields) => void;
}

/** The dialog that records a manual payment or confirms a card payment of the selected invoice. */
function PaymentModal({ modal, close, onRecord, pending, tried, live, sel, m, setM }: Readonly<PaymentModalProps>) {
  const { t } = useI18n();
  return (
    <Modal open={modal === "manual" || modal === "confirm"} onClose={close} title={t(modal === "confirm" ? "Confirm card payment" : "Record manual payment")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={onRecord}>{t(modal === "confirm" ? "Confirm payment" : "Record payment")}</Btn></>}>
      {sel && <Field label={t("Amount (must equal invoice — full payment only)")} error={tried && Math.round(Number(m.amount) * 100) !== sel.amountMinor ? t("Must equal {amount}", { amount: sel.amt }) : undefined}><Input type="number" value={m.amount} onChange={(e) => { setM({ ...m, amount: e.target.value }); }} disabled={modal === "confirm"} /></Field>}
      <Field label={t("Reference")} error={tried && !m.ref.trim() ? t("Reference is required") : undefined}><Input value={m.ref} onChange={(e) => { setM({ ...m, ref: e.target.value }); }} placeholder="manual-2026-0189" maxLength={128} /></Field>
      {live ? <Field label={t("Reason")} error={tried && !m.reason.trim() ? t("A reason is required") : undefined}><Input value={m.reason} onChange={(e) => { setM({ ...m, reason: e.target.value }); }} placeholder={t("Bank transfer received")} maxLength={1000} /></Field> : <Field label={t("Paid on")}><Input type="date" value={m.paidAt} onChange={(e) => { setM({ ...m, paidAt: e.target.value }); }} /></Field>}
      {modal === "manual" && <p className="text-[11px] text-muted-foreground">{t("Marks the invoice paid; the payment method stays “not selected”. Related restrictions move to “release requested” when all their cause invoices are paid. Resubmitting the same reference returns the same result.")}</p>}
    </Modal>
  );
}

export function BillingView({ live }: Readonly<{ live?: BillingLive }>) {
  const i = useI18n(), { t } = i;
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const refreshThen = useRefreshThen(pending);
  const [conflict, setConflict] = useState(false);
  const nav = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.replace(q.size > 0 ? `${pathname}?${q}` : pathname, { scroll: false });
  };
  const act = <Value,>(fn: () => Promise<ActionResult<Value>>, ok: string | ((v: Value) => string), after?: (v: Value) => void) => {
    start(async () => {
      const r = await reached(fn); // no answer reads as unavailable (IR718)
      if (r.ok) {
        refreshThen(() => { toast(typeof ok === "string" ? ok : ok(r.value)); after?.(r.value); });
        return;
      }
      toast(actionMessage(r, t), "crit");
      if (r.messageKey === "error.versionConflict") setConflict(true);
    });
  };
  const statusText: Record<InvoiceStatus, string> = { Unpaid: t("Unpaid"), Overdue: t("Overdue"), Processing: t(PROCESSING), Paid: t("Paid") };

  const [urlTab, setUrlTab] = useUrlTab<Tab>({ invoices: "invoices", inquiries: "inquiries", payouts: "payouts" }, "invoices");
  const tab = live ? live.tab : urlTab;
  const setTab = (id: Tab) => { if (live) nav({ tab: id === "invoices" ? null : id, invoiceId: null, inquiryId: null, statementId: null }); else setUrlTab(id); };

  // invoices
  const [demoList, setDemoList] = useState<InvoiceRow[]>(seed);
  const list = live ? live.rows : demoList;
  const [f, setF] = useState<"All" | InvoiceStatus>("All");
  const [demoSel, setDemoSel] = useState(seed[2]?.id ?? seed[0].id);
  const sel = list.find((x) => x.id === (live ? live.selectedInvoice?.id : demoSel)) ?? list.at(0) ?? null;
  const detail = live?.selectedInvoice;
  const shown = list.filter((x) => f === "All" || x.st === f);
  const hasPayment = live ? (detail?.payments.length ?? 0) > 0 : !isNone(sel?.paymentState);
  // a failed or expired card payment leaves the invoice open to a manual one (IR447)
  const isManualBlocked = live ? !(detail?.manualAllowed ?? true) : !isNone(sel?.paymentState) && sel.paymentState !== "failed";
  const [modal, setModal] = useState<null | "create" | "manual" | "confirm">(null);
  const [m, setM] = useState({ amount: "", ref: "", reason: "", paidAt: "2026-09-14" });
  const [tried, setTried] = useState(false);
  const [reminder, setReminder] = useState(noReminder);
  const [demoReminded, setDemoReminded] = useState<string | null>(null);
  const contracts = live ? live.contracts : seedContracts;
  const [nw, setNw] = useState({ contractId: "", from: "", to: "", dueAt: "" });
  const contract = contracts.find((k) => k.id === nw.contractId) ?? contracts[0];
  const close = () => { setModal(null); setTried(false); };
  const select = (id: string) => {
    setConflict(false);
    setReminder(noReminder);
    if (live) nav({ invoiceId: id, inquiryId: null });
    else setDemoSel(id);
  };
  const recipients = live?.recipients ?? [];
  const recipient = recipients.find((r) => r.id === reminder.recipient) ?? recipients[0];
  const channels: string[] = live ? recipient?.allowedChannels ?? [] : ["whatsapp", "email"];
  const channel = oneOf(channelIds, channels.includes(reminder.channel) ? reminder.channel : channels[0] ?? "email", "email");
  const channelName = (c: string) => {
    if (c === "whatsapp") return "WhatsApp";
    return t(c === "email" ? "Email" : "In-app");
  };
  const openPayment = (kind: "manual" | "confirm") => {
    if (!sel) return;
    setM({ amount: (sel.amountMinor / 100).toFixed(2), ref: "", reason: "", paidAt: m.paidAt });
    setModal(kind);
  };
  const record = () => {
    setTried(true);
    if (!sel || !m.ref.trim() || Math.round(Number(m.amount) * 100) !== sel.amountMinor || (live && !m.reason.trim())) return;
    if (live) { act(() => recordManualPayment(sel.id, sel.version, m.ref.trim(), sel.amountMinor, sel.currency, m.reason.trim()), t("Manual payment recorded"), close); return; }
    if (demoReminded) setConflict(true);
    setDemoList((l) => l.map((x) => (x.id === sel.id ? { ...x, st: "Paid", method: "Method not selected · confirmed", methodName: NO_METHOD, paymentState: "confirmed" } : x)));
    toast(t("Manual payment recorded"));
    close();
  };
  const confirm = () => {
    setTried(true);
    const id = detail?.processingPaymentId;
    const version = detail?.processingPaymentVersion;
    if (!sel || !m.ref.trim() || !m.reason.trim() || !id || isNone(version)) return;
    act(() => confirmCardPayment(id, version, m.ref.trim(), sel.amountMinor, sel.currency, m.reason.trim()), t("Card payment confirmed"), close);
  };
  const create = () => {
    setTried(true);
    if (!contract || !nw.from || !nw.to || !nw.dueAt || !isBefore(nw.from, nw.to)) return;
    if (!live) {
      toast(t("Invoice created"));
      close(); return;
    }
    act(() => createInvoice({ contractId: contract.id, contractVersion: contract.version, from: nw.from, to: nw.to, dueAt: nw.dueAt, amountMinor: contract.priceMinor, currency: contract.currency }), t("Invoice created"), close);
  };
  // the reminder the customer gets, in this screen's language: the invoice name from notifications.preview with the
  // invoice's amount and due date (the preview carries neither); the demo shows it without asking
  const message = sel && (reminder.preview || !live) ? previewText(channel, { number: reminder.preview || sel.number, amount: sel.amt, dueDate: sel.due, status: "Overdue" }, t) : null;
  const preview = () => {
    if (!sel || !recipient || !reminder.reason.trim()) return;
    act(() => previewReminder(sel.id, recipient.id, channel, reminder.reason.trim()), t("Preview ready — nothing is sent yet"), (name) => { setReminder((r) => ({ ...r, preview: name })); });
  };
  const send = () => {
    if (!sel || !reminder.reason.trim()) return;
    if (!live) {
      setDemoReminded(sel.id);
      toast(t("Reminder queued (simulated)")); return;
    }
    if (!recipient) return;
    act(() => sendReminder(sel.id, sel.version, recipient.id, channel, reminder.reason.trim()), t("Reminder recorded (delivery simulated)"), () => { setReminder(noReminder); });
  };

  // inquiries
  const inquiries = live ? live.inquiries : seedInquiries;
  const [demoIq, setDemoIq] = useState(seedInquiries[0].id);
  const [iqState, setIqState] = useState<"all" | "received" | "answered">("all");
  const iqShown = inquiries.filter((x) => iqState === "all" || x.state === iqState);
  const iq = inquiries.find((x) => x.id === (live ? live.selectedInquiryId : demoIq)) ?? iqShown.at(0) ?? null;
  const iqInvoice = iq?.invoiceId ?? null; // the invoice an inquiry is about, opened from its card
  const [reply, setReply] = useState("");
  const linked = sel ? inquiries.filter((q) => q.invoiceId === sel.id) : [];
  const invoiceLabel = (id: string) => list.find((x) => x.id === id)?.number ?? id;
  const openInquiry = (id: string) => {
    setReply("");
    setTried(false);
    if (live) nav({ tab: "inquiries", inquiryId: id, invoiceId: null });
    else { setDemoIq(id); setTab("inquiries"); }
  };
  const openInvoice = (id: string) => {
    if (live) { nav({ tab: null, invoiceId: id, inquiryId: null, customerId: null, propertyId: null, contractId: null, overdueOnly: null, from: null, to: null }); return; }
    setDemoSel(id);
    setTab("invoices");
  };

  const isOtherZone = i.display.timeZone !== KL;
  return (
    <Page>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "invoices", label: t("Invoices"), count: list.length }, { id: "inquiries", label: t("Inquiries"), count: inquiries.length }, { id: "payouts", label: t("Contractor payouts"), count: live ? live.statements?.length : 1 }]} />
      {tab === "payouts" && (live ? <PayoutsTab live={live} nav={nav} act={act} pending={pending} /> : <ContractorPayouts />)}{tab === "invoices" && (
        <>
          {live && <ScopeBar live={live} nav={nav} />}
          <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>{[[t("Outstanding"), totals(list, ["Unpaid", "Overdue", PROCESSING]), t("unpaid + overdue + processing")], [t("Overdue"), totals(list, ["Overdue"]), t("reminders allowed")], [t(PROCESSING), totals(list, [PROCESSING]), t("awaiting HQ confirmation")], live?.months ? [t("Paid in period"), totals(list, ["Paid"]), live.months] : [t("Paid"), totals(list, ["Paid"]), t("in this scope")]].map(([a, b, c]) => <div key={a} className="rounded-2xl border border-line bg-surface p-4"><div className="text-xs text-muted-foreground">{a}</div><div className="text-xl font-bold">{b}</div><div className="text-[11px] text-muted-foreground">{c}</div></div>)}</div>
          <p className="text-[11px] text-muted-foreground">{t("Totals per currency — never converted")}{isOtherZone && ` · ${t("Billing periods and due dates are Kuala Lumpur dates ({zone}).", { zone: KL })}`}</p>
          <div className="flex flex-wrap items-center justify-between gap-3"><Tabs value={f} onChange={setF} tabs={(["All", "Unpaid", "Overdue", PROCESSING, "Paid"] as const).map((k) => ({ id: k, label: k === "All" ? t("All") : entryOf(statusText, k), count: k === "All" ? list.length : list.filter((x) => x.st === k).length }))} /><Btn size="sm" variant="primary" onClick={() => { setNw({ contractId: contracts[0]?.id ?? "", from: "", to: "", dueAt: "" }); setModal("create"); }}><Icon name="add" /> {t("Create invoice")}</Btn></div>
          {sel ? (
            <div className="split-rev">
              <Card title={t("Invoices")} className="self-start">{shown.length === 0 ? <EmptyState title={f === "All" ? t("No invoices") : t("No {status} invoices", { status: entryOf(statusText, f).toLowerCase() })}>{t("Choose another status.")}</EmptyState> : <div className="flex flex-col gap-2">{shown.map((x) => <ListRow key={x.id} selected={sel.id === x.id} onClick={() => { select(x.id); }}><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><b className="truncate text-[13px]">{x.number}</b><b className="text-[13px]">{x.amt}</b></div><div className="text-[11px] text-muted-foreground">{x.meta}</div><div className="mt-0.5 flex items-center gap-2 text-[11px]"><Badge tone={tone(x.st)}>{entryOf(statusText, x.st)}</Badge><span className="text-muted-foreground">{x.method}</span></div></div></ListRow>)}</div>}</Card>
              <div className="flex min-w-0 flex-col gap-4">
                <Card title={sel.number} sub={`${sel.meta} · ${t("Invoice v{version}", { version: sel.version })}`} action={<span className="text-lg font-bold">{sel.amt}</span>}>
                  <SummaryList cols={2} items={[[t("Billing period"), sel.period], [t("Due"), sel.due], [t("Payment method"), sel.methodName], [t("Payment status"), paymentState(sel.st, hasPayment, sel.paymentState, t)]]} />
                  {detail && detail.payments.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{t("Payments: {list}", { list: detail.payments.join(" · ") })}</p>}
                  {sel.st === PROCESSING && <div className="mt-3"><Btn variant="primary" disabled={pending || (live && !detail?.processingPaymentId)} onClick={() => { if (live) { openPayment("confirm"); return; } setDemoList((l) => l.map((x) => (x.id === sel.id ? { ...x, st: "Paid" } : x))); toast(t("Card payment confirmed")); }}>{t("Confirm card payment")}</Btn></div>}
                  {(sel.st === "Unpaid" || sel.st === "Overdue") && (isManualBlocked
                    ? <p className="mt-3 text-xs text-muted-foreground">{t("Manual recording waits while a payment is started ({method}). The customer can finish or retry the card payment.", { method: sel.method })}</p>
                    : <><p className="mt-3 text-xs text-muted-foreground">{t(hasPayment ? "The customer's card payment did not go through. Record a manual payment if it was received outside the app (e.g. bank transfer)." : "The customer has not started a payment. Record a manual payment if it was received outside the app (e.g. bank transfer).")}</p><div className="mt-2"><Btn onClick={() => { openPayment("manual"); }}>{t("Record manual payment…")}</Btn></div></>)}
                  {conflict && <div className="mt-3"><Banner tone="warn">{t("The invoice changed first (for example a payment arrived), so the action was stopped. The screen shows the latest version.")}</Banner></div>}
                </Card>
                {sel.st === "Overdue" && <ReminderCard live={live} recipients={recipients} recipient={recipient} reminder={reminder} setReminder={setReminder} channel={channel} channels={channels} channelName={channelName} message={message} pending={pending} onPreview={preview} onSend={send} />}
                <RelatedRestrictions ids={live ? detail?.restrictionIds ?? [] : ["restriction-limited-a"]} canOpen={live?.canOpenRestrictions ?? true} />
                <Card title={t(CUSTOMER_INQUIRIES)}>
                  {linked.length === 0 ? <p className="text-xs text-muted-foreground">{t("No inquiry about this invoice.")}</p> : <div className="flex flex-col gap-2">{linked.map((q) => (
                      <div key={q.id} className={`rounded-xl p-2 ${live?.selectedInquiryId === q.id ? "bg-primary-soft" : ""}`}><p className="text-[13px]">{q.text}</p><p className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">{t("{kind} · received {time} · {customer}", { kind: q.kind, time: q.at, customer: q.cust })} {q.state === "answered" && <Badge tone="ok">{t("Answered")}</Badge>}<Plain touch className="font-semibold text-primary" onClick={() => { openInquiry(q.id); }}>{t("Open in Inquiries")} <Icon name="arrowRight" /></Plain></p></div>
                    ))}</div>}
                </Card>
              </div>
            </div>
          ) : <Card title={t("Invoices")}><EmptyState title={t("No invoices")}>{t(!live || anySet(live.scope.customerId, live.scope.propertyId, live.scope.contractId, live.scope.overdueOnly, live.scope.from, live.scope.to) ? "No invoice matches this scope." : "No invoice has been issued yet.")}</EmptyState></Card>}
        </>
      )}{tab === "inquiries" && <InquiriesPanel inquiries={inquiries} iqState={iqState} setIqState={setIqState} iqShown={iqShown} iq={iq} iqInvoice={iqInvoice} openInquiry={openInquiry} openInvoice={openInvoice} reply={reply} setReply={setReply} tried={tried} setTried={setTried} pending={pending} act={act} invoiceLabel={invoiceLabel} live={live} toast={toast} />}
      <PaymentModal modal={modal} close={close} onRecord={modal === "confirm" ? confirm : record} pending={pending} tried={tried} live={live} sel={sel} m={m} setM={setM} />
      <CreateInvoiceModal open={modal === "create"} close={close} create={create} pending={pending} tried={tried} nw={nw} setNw={setNw} contract={contract} contracts={contracts} />
    </Page>
  );
}

/** A record's ID as the screens show it: the first 8 characters of a UUID, a fixture ID of the demo as it is. */
const shortId = (id: string) => (/^[0-9a-f-]{36}$/.test(id) ? id.slice(0, 8) : id);

/** The inquiry's restriction: a link to it (live), its ID (demo), or none. */
function restrictionCell(id: string | null | undefined, isLive: boolean): React.ReactNode {
  if (!id) return <>—</>;
  return isLive ? <Link key="r" className="font-mono font-semibold text-primary" href={`/admin/restrictions?restrictionId=${id}`}>{shortId(id)}</Link> : <span>{id}</span>;
}
/** The restrictions this invoice is a cause of (DD-A08 step 6): their IDs with a link each to the restriction on the
Restrictions screen, which checks restriction.read itself; their state and units are not read here (IR321). */
function RelatedRestrictions({ ids, canOpen }: Readonly<{ ids: string[]; canOpen: boolean }>) {
  const { t } = useI18n();
  return (
    <Card title={t(ids.length > 1 ? "Related restrictions" : "Related restriction")}>
      {ids.length === 0 ? <p className="text-xs text-muted-foreground">{t("No restriction cites this invoice.")}</p> : (
        <div className="flex flex-col gap-1.5">{ids.map((id) => (
            <p key={id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]"><span className="font-mono font-semibold">{shortId(id)}</span>{canOpen ? <Link className="text-xs font-semibold text-primary" href={`/admin/restrictions?restrictionId=${id}`}>{t("Open restriction")} <Icon name="arrowRight" /></Link> : <span className="text-xs text-muted-foreground"><Icon name="locked" /> {t("Your role can’t open Restrictions")}</span>}</p>
          ))}
          <p className="text-xs text-muted-foreground">{t(ids.length > 1 ? "This invoice is a cause of these restrictions. Once all cause invoices of a restriction are paid, it moves to “release requested”. Their states and units are on the Restrictions screen (“View restrictions”)."
            : "This invoice is a cause of this restriction. Once all of its cause invoices are paid, it moves to “release requested”. Its state and units are on the Restrictions screen (“View restrictions”).")}</p>
        </div>
      )}
    </Card>
  );
}

/** The billing months of the scope (IR321): Kuala Lumpur months, the first not after the last; either may stay open. */
function BillingMonths({ from, to, onChange }: Readonly<{ from?: string; to?: string; onChange: (from: string | null, to: string | null) => void }>) {
  const { t } = useI18n();
  const [f, setF] = useState({ from: from ?? "", to: to ?? "" });
  const [source, setSource] = useState(`${from ?? ""}:${to ?? ""}`);
  if (source !== `${from ?? ""}:${to ?? ""}`) { // the fields restart from each new URL (adjust state during render)
    setSource(`${from ?? ""}:${to ?? ""}`);
    setF({ from: from ?? "", to: to ?? "" });
  }
  const isReversed = !!f.from && !!f.to && isAfter(f.from, f.to);
  const change = (next: { from: string; to: string }) => {
    setF(next);
    if (!(next.from && next.to && isAfter(next.from, next.to))) onChange(next.from || null, next.to || null);
  };
  return (
    <>
      <Field label={t("Billing months from")} error={isReversed ? t("The first month must not be after the last") : undefined}><Input type="month" value={f.from} onChange={(e) => { change({ ...f, from: e.target.value }); }} /></Field>
      <Field label={t("Billing months to")}><Input type="month" value={f.to} onChange={(e) => { change({ ...f, to: e.target.value }); }} /></Field>
      {(filled(from) ?? filled(to)) !== undefined && <Btn size="sm" onClick={() => { change({ from: "", to: "" }); }}>{t("All months")} <Icon name="close" /></Btn>}
    </>
  );
}

type Act = <Value>(fn: () => Promise<ActionResult<Value>>, ok: string | ((v: Value) => string), after?: (v: Value) => void) => void;

/** The contractor payouts tab (FR-A23, DD-A23, Figma Admin 699:22119): the statement period, contractor and status
filters in the URL, the statements table, Generate drafts for a month that has ended, and the selected statement
with its lines, questions and actions. Every write needs billing.payment and is audited (IR322). */
function PayoutsTab({ live, nav, act, pending }: Readonly<{ live: BillingLive; nav: (patch: Record<string, string | null>) => void; act: Act; pending: boolean }>) {
  const i = useI18n(), { t } = i;
  const p = live.payouts ?? { contractors: [], lastClosed: "" };
  const rows = live.statements ?? [];
  const st = live.statement;
  const [generating, setGenerating] = useState(false);
  const [month, setMonth] = useState(p.lastClosed);
  const [answers, setAnswers] = useState<Record<string, { reply: string; adjustment: string }>>({});
  const answer = (id: string) => answers[id] ?? { reply: "", adjustment: "" };
  const setAnswer = (id: string, patch: Partial<{ reply: string; adjustment: string }>) => { setAnswers((a) => ({ ...a, [id]: { ...answer(id), ...patch } })); };
  const isFiltered = [p.period, p.contractorOrgId, p.status].some((v) => filled(v) !== undefined);
  const isEnded = /^\d{4}-\d{2}$/.test(month) && !isAfter(month, p.lastClosed);
  const generate = () => { act(() => generatePayouts(month), (n) => t(n === 1 ? "1 draft statement generated for {period}" : "{n} draft statements generated for {period}", { n, period: month }), () => { setGenerating(false); nav({ period: month, status: null, statementId: null }); }); };
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("Period")}><Input type="month" value={p.period ?? ""} onChange={(e) => { nav({ period: e.target.value || null, statementId: null }); }} /></Field>
        <Field label={t("Contractor")}><Select value={p.contractorOrgId ?? ""} onChange={(e) => { nav({ contractorOrgId: e.target.value || null, statementId: null }); }}><option value="">{t("All contractors")}</option>{p.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label={t("Status")}><Select value={p.status ?? ""} onChange={(e) => { nav({ status: e.target.value || null, statementId: null }); }}><option value="">{t("All statuses")}</option>{(["draft", "approved", "paid"] as const).map((x) => <option key={x} value={x}>{statementWord(STATEMENT_WORD.get(x) ?? "Paid", t)}</option>)}</Select></Field>
        {isFiltered && <Btn size="sm" onClick={() => { nav({ period: null, contractorOrgId: null, status: null, statementId: null }); }}>{t("Clear the filters")}</Btn>}
      </div>
      <div className="split-rev">
        <Card title={p.period ? t("Statements · {period}", { period: monthsText(p.period, p.period, i) ?? p.period }) : t("Statements")} className="self-start" action={<Btn size="sm" onClick={() => { setMonth(p.period && !isAfter(p.period, p.lastClosed) ? p.period : p.lastClosed); setGenerating(true); }}>{t(GENERATE_DRAFTS)}</Btn>}>
          {rows.length === 0 ? <EmptyState title={t("No statements")}>{t(isFiltered ? "No statement matches these filters." : "Generate the drafts of a month that has ended.")}</EmptyState> : (
            <DataTable rows={rows} rowKey={(r) => r.id} selectedKey={st?.id} onRowClick={(r) => { nav({ statementId: r.id }); }} cols={[
              { key: "c", label: t("Contractor / statement"), render: (r) => <span><b className="text-[13px]">{r.contractor}</b><span className="block text-[11px] text-muted-foreground">{r.period} · {t(r.jobs === 1 ? "1 job" : "{n} jobs", { n: r.jobs })}</span></span> },
              { key: "q", label: t("Queries"), render: (r) => (r.queryCount === 0 ? "—" : <span>{t(r.queryCount === 1 ? "1 query" : "{n} queries", { n: r.queryCount })}{r.openQueries > 0 && <> <Badge tone="warn">{t("{n} open", { n: r.openQueries })}</Badge></>}</span>) },
              { key: "n", label: t("Net"), render: (r) => <span className="font-semibold">{r.net}</span> },
              { key: "s", label: t("Status"), render: (r) => <Badge tone={statementTone(r.status)}>{r.statusText}</Badge> },
              { key: "a", label: "", render: (r) => <span className="text-xs font-semibold text-primary">{t(r.status === "Draft" ? "Review" : "Open")}</span> },
            ]} />
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">{t("Drafts are generated on the 1st from review-accepted jobs × the contractor's rate card. Approve → the contractor sees it; Mark paid after the bank transfer (manual in this demo).")}</p>
        </Card>
        {live.statementMissing ? <EmptyState title={t("That statement is not in this list")}>{t("It does not exist, or the period, contractor or status filter hides it.")}</EmptyState> : st && (
          <Card title={`${st.contractor} · ${st.period}`} sub={t("Priced by the rate card effective at acceptance · pays {date}", { date: st.payDate })} className="self-start"
            action={<span className="flex gap-2">{st.status === "Draft" && <Btn size="sm" variant="primary" disabled={pending} onClick={() => { act(() => transitionStatement(st.id, st.version, "approve"), t("Statement approved")); }}>{t("Approve")}</Btn>}{st.status === "Approved" && <Btn size="sm" variant="primary" disabled={pending || !st.payable} onClick={() => { act(() => transitionStatement(st.id, st.version, "mark_paid"), t("Marked paid")); }}>{t("Mark paid")}</Btn>}{st.status === "Approved" && !st.payable && <span className="self-center text-[11px] text-muted-foreground">{t("Payable on or after {date}", { date: st.payDate })}</span>}</span>}>
            <SummaryList items={[
              [t("Jobs"), String(st.jobs)], [t("Gross"), st.gross], [t("Deductions"), st.deductions], [t("Net"), st.net], [t("Status"), st.statusText],
              ...(st.approvedBy ? [[t("Approved by"), st.approvedBy] as [string, string]] : []),
            ]} />
            {st.status === "Approved" && !st.payable && <p className="mt-2 text-[11px] text-muted-foreground">{t("Mark paid unlocks on the pay date ({date}). Payouts need “Confirm payments”; every action is audited.", { date: st.payDate })}</p>}
            {st.lines.length > 0 && <div className="mt-3"><DataTable rows={st.lines} rowKey={(r) => r.id} cols={[{ key: "j", label: t("Job"), render: (r) => <span className="font-mono text-xs">{r.job}</span> }, { key: "w", label: t("Work"), render: (r) => r.work }, { key: "k", label: t("Kind"), render: (r) => r.kind }, { key: "a", label: t("Amount"), render: (r) => r.amount }, { key: "n", label: t("Note"), render: (r) => r.note }]} /></div>}
            {st.queries.map((q) => (
              <div key={q.id} className="mt-3 rounded-xl bg-surface2 p-3 text-[13px]">
                <b>{q.topic}</b> · {q.line} · <Badge tone={q.open ? "warn" : "ok"}>{q.state}</Badge>
                <p className="mt-1">“{q.message}”</p>
                {q.reply ? <p className="mt-1 text-xs text-muted-foreground">{q.adjustment ? t("Reply: {reply} · adjustment {amount}, added to the contractor's next draft", { reply: q.reply, amount: q.adjustment }) : t("Reply: {reply}", { reply: q.reply })}</p> : (
                  <div className="mt-2 flex flex-col gap-2">
                    <Textarea aria-label={t("Reply to the contractor")} value={answer(q.id).reply} onChange={(e) => { setAnswer(q.id, { reply: e.target.value }); }} placeholder={t("Reply to the contractor")} />
                    <div className="flex flex-wrap items-center gap-2"><Input aria-label={t("Adjustment")} type="number" value={answer(q.id).adjustment} onChange={(e) => { setAnswer(q.id, { adjustment: e.target.value }); }} placeholder={t("Adjustment (optional)")} className="w-48" /><Btn size="sm" disabled={pending || !answer(q.id).reply.trim()} onClick={() => { act(() => resolvePayoutQuery(st.id, st.version, q.id, answer(q.id).reply.trim(), answer(q.id).adjustment ? Math.round(Number(answer(q.id).adjustment) * 100) : null), t("Answered")); }}>{t("Answer")}</Btn></div>
                  </div>
                )}
              </div>
            ))}
            <p className="mt-2 text-[11px] text-muted-foreground">{t("Contractors see approved and paid statements only (Partner › Payouts).")}</p>
          </Card>
        )}
      </div>
      <Modal open={generating} onClose={() => { setGenerating(false); }} title={t(GENERATE_DRAFTS)} footer={<><Btn onClick={() => { setGenerating(false); }}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending || !isEnded} onClick={generate}>{t(GENERATE_DRAFTS)}</Btn></>}>
        <Field label={t("Month")} error={month && !isEnded ? t("Only a month that has ended (Kuala Lumpur) can be generated") : undefined} hint={t("Kuala Lumpur months; the last one that has ended is {month}", { month: monthsText(p.lastClosed, p.lastClosed, i) ?? p.lastClosed })}><Input type="month" value={month} max={p.lastClosed} onChange={(e) => { setMonth(e.target.value); }} /></Field>
        <p className="text-xs text-muted-foreground">{t("Drafts come from the jobs whose report HQ accepted in that month, priced by each contractor's rate card. Generating again rebuilds the drafts; approved and paid statements stay as they are.")}</p>
      </Modal>
    </>
  );
}
