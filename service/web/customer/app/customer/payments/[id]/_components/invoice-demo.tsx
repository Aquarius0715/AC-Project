"use client";
const PROCESSING = "processing";

import Link from "next/link";
import { useState } from "react";
import { Badge, Banner, Btn, Card, DemoBadge, Modal, Page, SummaryList, Timeline, useToast, Plain } from "@ac/web/components/ui";
import { Icon } from "@ac/web/components/Icon";
import type { DemoContract, DemoInvoice } from "../../_lib/demo-contracts";

/** The Phase 1A demo of /customer/payments/[id] (fixtures; DATA_SOURCE≠API): the invoice and contract of the list. */
export function InvoiceDemo({ invoice, contract, tab }: Readonly<{ invoice: DemoInvoice; contract: DemoContract; tab?: string }>) { // SCR-C11 tabs: payment (default) · restriction · inquiry
  const { id } = invoice;
  type Phase = "choose" | "processing" | "confirmed" | "failed";
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>("choose");
  const [method, setMethod] = useState<"credit" | "debit" | "bank">("credit");
  const [preview, setPreview] = useState<string | null>(null);
  const [reminders, setReminders] = useState(false);

  // as in API mode, the restriction tab exists only for an invoice that causes a restriction
  if (tab === "restriction" && invoice.restricted) {
    return (
      <Page>
        <div className="text-[13px] text-muted-foreground"><Link href={`/customer/payments/${id}`} className="font-semibold text-primary"><Icon name="arrowLeft" /> Invoice {id}</Link> › Cooling restriction</div>
        <Card title="Cooling restriction · restriction-limited-a" sub="RTO Plan · contract-rto-a">
          <SummaryList items={[["Reason", "Unpaid invoice invoice-overdue-a (120.00 MYR, due Sep 10)"], ["Notice", "Sent Sep 12 · in-app (demo)"], ["Start time", "Sep 13, 08:00 — policy: minimum cooling setpoint 24 °C"], ["Target units", "1 — Lobby AC (Office A)"], ["Release condition", "All cause invoices paid"], ["Release requested", "Sep 24, 09:41 — automatically after payment confirmation"]]} />
          <h3 className="mt-4 mb-2 text-[13px] font-bold">Per-unit state</h3>
          <div className="flex flex-col gap-2">
            <div className="rounded-xl border border-line p-3 text-[13px]"><b>Lobby AC</b> <Badge tone="warn">Applied</Badge> <Badge tone="primary">Release</Badge><div className="text-xs text-muted-foreground">Applied Sep 13 08:00 · offline since Sep 24 09:40 — release sent, waiting for device (fails after 30 s)</div></div>
            <div className="rounded-xl border border-line p-3 text-[13px]"><b>Study AC</b> <Badge tone="warn">Applied</Badge> <Badge tone="unknown">? Unknown (offline)</Badge><div className="text-xs text-muted-foreground">Offline since Sep 22 — apply result unknown; release sent, waiting for device response (fails after 30 s without response)</div></div>
          </div>
          <h3 className="mt-4 mb-2 text-[13px] font-bold">Timeline</h3>
          <Timeline items={[{ time: "Sep 12", title: "Scheduled" }, { time: "Sep 13 08:00", title: "Applied", tone: "warn" }, { time: "Sep 24 09:41", title: "Release requested" }, { time: "—", title: "Released (only when the unit confirms)", tone: "ok" }]} />
          <div className="mt-3"><Banner>Status stays “Release requested” until Lobby AC confirms. It is never shown as Released while the device result is unknown.</Banner></div>
          <p className="mt-3 text-xs text-muted-foreground">Inquiries are received in-app only — nothing is sent externally.</p>
        </Card>
      </Page>
    );
  }
  const isPaid = invoice.paid !== null;
  const scope = `${String(contract.units.length)} ${contract.units.length === 1 ? "unit" : "units"} (${contract.units.map(([n]) => n).join(", ")})`;

  const pay = () => {
    setPhase(PROCESSING);
    setTimeout(() => { setPhase(method === "debit" ? "failed" : "confirmed"); }, 1800);
  };
  // the amount card's badge: paid, confirmed or processing in this demo, else unpaid
  const amountBadge = () => {
    if (isPaid) return <Badge tone="ok" icon="check">Paid</Badge>;
    if (phase === "confirmed") return <Badge tone="ok" icon="check">Confirmed</Badge>;
    return phase === PROCESSING ? <Badge tone="primary">Processing</Badge> : <Badge tone="crit">Unpaid</Badge>;
  };
  return (
    <Page>
      <div className="text-[13px] text-muted-foreground"><Link href="/customer/payments" className="font-semibold text-primary"><Icon name="arrowLeft" /> Contracts & payments</Link> › Invoice {id}</div>
      <Banner tone="warn" action={<DemoBadge />}>Demo payment — no real money moves. No card number, CVV or expiry is collected.</Banner>
      <div className="split">
        <Card title="Amount due" action={amountBadge()}>
          <div className="text-[32px] font-bold">{invoice.amount} <span className="text-base text-muted-foreground">MYR</span></div>
          <p className="text-xs text-muted-foreground">Due {invoice.due} · issued {invoice.issued}</p>
          <SummaryList items={[["Contract", `${contract.name} · ${contract.id}`], ["Contract scope", scope]]} />
          {!isPaid && phase === "choose" && (
            <>
              <h3 className="mt-4 mb-2 text-[13px] font-bold">Payment method</h3>
              <div className="flex flex-col gap-2">
                {([["credit", "Credit card (demo)", "Simulated card payment — no card details"], ["debit", "Debit card (demo)", "Simulated card payment — no card details (this one fails in the demo)"], ["bank", "Payment instructions", "Bank transfer details — viewing them does not pay the invoice"]] as const).map(([k, t, d]) => (
                    <Plain card key={k} onClick={() => { setMethod(k); }} aria-pressed={method === k} className={`rounded-xl border p-3 text-left ${method === k ? "border-primary bg-primary-soft/60" : "border-line hover:bg-surface2"}`}><b className="text-[13px]">{t}</b><div className="text-xs text-muted-foreground">{d}</div></Plain>
                  ))}
              </div>
              <div className="mt-3 flex justify-end">{method === "bank" ? <Btn onClick={() => { toast("Bank instructions shown — invoice stays unpaid", "warn"); }}>View instructions</Btn> : <Btn variant="primary" onClick={pay}>Pay now</Btn>}</div>
            </>
          )}
          {phase === PROCESSING && <div className="mt-4"><Banner>Processing… “Processing” is not paid. HQ confirms the payment.</Banner></div>}
          {phase === "confirmed" && <div className="mt-4"><Banner tone="ok">Payment confirmed (demo). Restriction release pending — cooling is restored only after the units confirm.</Banner></div>}
          {phase === "failed" && <div className="mt-4"><Banner tone="crit" action={<Btn size="sm" onClick={() => { setMethod("credit"); setPhase("choose"); }}>Retry</Btn>}>Payment failed — invoice stays unpaid. Retry or choose another method.</Banner></div>}
        </Card>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Payment history">{phase === "confirmed" || isPaid ? <p className="text-[13px]">Demo card payment · {invoice.paid ?? "just now"} · {invoice.amount} MYR</p> : <p className="text-xs text-muted-foreground">No payments yet</p>}</Card>
          <Card title="Payment reminders" action={<Btn size="sm" variant="ghost" aria-label={reminders ? "Hide reminders" : "Show reminders"} aria-expanded={reminders} onClick={() => { setReminders((r) => !r); }}><Icon name={reminders ? "chevronUp" : "chevronDown"} /></Btn>} sub="Notifications only — not payment methods">
            {reminders && ([["Email", "Demo record Sep 10"], ["WhatsApp", "Demo record Sep 12"]] as const).map(([c, d]) => <div key={c} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-[13px]"><span>{c} · {d}<span className="block text-xs text-muted-foreground">Sent {d.replace("Demo record ", "")} (demo record)</span></span><Btn size="sm" variant="ghost" onClick={() => { setPreview(c); }}>View preview</Btn></div>)}
          </Card>
        </div>
      </div>
      {invoice.restricted && <Banner tone="warn" action={<Link className="text-xs font-semibold text-primary" href={`/customer/payments/${id}?tab=restriction`}>View restriction <Icon name="arrowRight" /></Link>}><b>Cooling restriction active</b> — 1 unit in scope · Lobby AC (Office A) — minimum cooling setpoint 24 °C. Paying does not restore cooling immediately.</Banner>}
      <Modal open={!!preview} onClose={() => { setPreview(null); }} title={`${preview ?? ""} preview`} footer={<Btn onClick={() => { setPreview(null); }}>Close</Btn>}><p className="rounded-xl bg-surface2 p-3 text-[13px]">Your invoice {id} ({invoice.amount} MYR) is due on {invoice.due}. Pay by card or view payment instructions in the app.</p><p className="text-xs text-muted-foreground">Preview only — nothing was sent.</p></Modal>
    </Page>
  );
}
