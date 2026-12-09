"use client";
const CONTRACTOR_A = "contractor-a";
const TIME_PROPOSED = "time_proposed";
const IN_PROGRESS = "in_progress";
const CONTRACTORS = "contractors";
const CONTRACTOR = "contractor";
const TEXT_10_00_12_00 = "10:00–12:00";

import { useState } from "react";
import { Badge, Banner, Btn, Card, Choice, DataTable, Field, Input, Kpi, ListRow, Modal, Page, Select, SummaryList, Tabs, Textarea, Timeline, cx, useToast, Plain, MockSearchSelect } from "@ac/web/components/ui";
import { JobStatusBadge, OriginBadge, PreferredSlotsInput, Rank, preferredError } from "@ac/web/components/JobBits";
import { type Job, type JobStatus, type Slot, fitFor, fmt, jobActions, longDate, statusLabel, useJobs } from "@ac/web/lib/jobs";
import { Icon } from "@ac/web/components/Icon";
import { oneOf } from "@ac/web/lib/oneOf";
import { nonEmpty } from "@ac/web/lib/lists";

const PIPE: JobStatus[] = ["requested", TIME_PROPOSED, "offered", "accepted", "assigned", IN_PROGRESS, "submitted", "rework_requested", "completed", "on_hold"];
const ORDER: JobStatus[] = ["requested", TIME_PROPOSED, "offered", "accepted", "assigned", IN_PROGRESS, "on_hold", "submitted", "rework_requested", "completed", "cancelled"];
const plans = nonEmpty([
  { id: "plan-living-a", name: "Living room AC — periodic inspection & filter cleaning", rule: "Every 3 months · day 8 · customer-a · next visit 2026-12-08", unit: "Living room AC", delivery: "Internal · tech-internal-b" },
  { id: "plan-lobby-b", name: "Lobby AC — quarterly inspection", rule: "Every 3 months · day 1 · customer-b · next 2026-11-01", unit: "Lobby AC", delivery: "Offer to contractor-a" },
]);

/** The Phase 1A demo of the maintenance coordinator (fixture jobs, plans, contractors and SLA). */
export function JobsDemo({ jobId, tab: initial }: Readonly<{ jobId?: string; tab?: string }>) {
  type Tab = "jobs" | "plans" | "contractors" | "sla";
  const sp = { jobId, tab: initial };
  const jobs = useJobs();
  const [tab, setTab] = useState<Tab>(oneOf(["plans", CONTRACTORS, "sla"] as const, sp.tab ?? "", "jobs"));
  const [selId, setSelId] = useState(sp.jobId ?? "job-c07");
  const [origin, setOrigin] = useState<"all" | "request" | "plan">("all");
  const [delivery, setDelivery] = useState<"all" | "internal" | "contractor">("all");
  const [stage, setStage] = useState<JobStatus | null>(null);
  type JobDialog = { kind: "book"; slot: Slot } | { kind: "propose" } | { kind: "new" } | { kind: "reason"; what: "rework" | "hold" | "reassign" } | { kind: "classify" };
  const [modal, setModal] = useState<JobDialog | null>(null);
  const list = [...jobs].filter((j) => j.status !== "cancelled").toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    .filter((j) => (origin === "all" || j.origin === origin) && (delivery === "all" || j.delivery === delivery) && (!stage || j.status === stage));
  const sel = jobs.find((j) => j.id === selId) ?? list[0];
  return (
    <Page className="max-w-[1440px]">
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "jobs", label: "Jobs", count: jobs.filter((j) => j.status !== "cancelled").length }, { id: "plans", label: "Plans", count: 2 }, { id: CONTRACTORS, label: "Contractors", count: 3 }, { id: "sla", label: "SLA by customer" }]} />
      {tab === "jobs" && (
        <>
          <div className="scroll-x"><div className="grid min-w-[880px] grid-cols-10 overflow-hidden rounded-2xl border border-line bg-surface">
            {PIPE.map((s) => <Plain key={s} onClick={() => { setStage(stage === s ? null : s); }} className={cx("border-r border-line px-3 py-2 text-left last:border-r-0 hover:bg-surface2", stage === s && "bg-primary-soft")}><div className="text-[11px] text-muted-foreground">{statusLabel[s]}</div><div className={cx("text-lg font-bold", s === TIME_PROPOSED && jobs.some((j) => j.status === s) && "text-warn")}>{jobs.filter((j) => j.status === s).length}</div></Plain>)}
          </div></div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Select className="w-auto" aria-label="Origin" value={origin} onChange={(e) => { setOrigin(oneOf(["all", "request", "plan"] as const, e.target.value, origin)); }}><option value="all">Origin: All</option><option value="request">Origin: Client request</option><option value="plan">Origin: Periodic plan</option></Select>
              <Select className="w-auto" aria-label="Delivery" value={delivery} onChange={(e) => { setDelivery(oneOf(["all", "internal", CONTRACTOR] as const, e.target.value, delivery)); }}><option value="all">Delivery: All</option><option value="internal">Delivery: Internal</option><option value="contractor">Delivery: Contractor</option></Select>
              {stage && <Btn size="sm" variant="ghost" onClick={() => { setStage(null); }}><Icon name="close" />{statusLabel[stage]}</Btn>}
            </div>
            <Btn variant="primary" onClick={() => { setModal({ kind: "new" }); }}><Icon name="add" /> New job</Btn>
          </div>
          <div className="split-rev">
            <Card title="Jobs · all customers" sub="status, earliest stage first" className="self-start">
              <div className="flex flex-col gap-1.5">{list.map((j) => (
                <ListRow key={j.id} selected={sel?.id === j.id} onClick={() => { setSelId(j.id); }}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2"><b className="truncate text-[13px]">{j.id} · {j.unit}</b><JobStatusBadge s={j.status} /></div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground"><OriginBadge origin={j.origin} />{j.customer} · {j.type}</div>
                    <div className={cx("text-[11px]", j.followUpClass === "pending" ? "font-semibold text-warn" : "text-muted-foreground")}>{rowLine(j)}</div>
                  </div>
                </ListRow>
              ))}{list.length === 0 && <p className="text-xs text-muted-foreground">No jobs in this filter.</p>}</div>
            </Card>
            {sel && <JobDetail j={sel} open={setModal} />}
          </div>
        </>
      )}
      {tab === "plans" && <PlansDemo />}
      {tab === CONTRACTORS && <Contractors />}
      {tab === "sla" && <Sla />}
      {modal?.kind === "book" && sel && <BookModal j={sel} slot={modal.slot} onClose={() => { setModal(null); }} />}
      {modal?.kind === "propose" && sel && <ProposeModal j={sel} onClose={() => { setModal(null); }} />}
      {modal?.kind === "new" && <NewJobModal onClose={() => { setModal(null); }} onDone={(id) => { setModal(null); setSelId(id); }} />}
      {modal?.kind === "reason" && sel && <ReasonModal what={modal.what} j={sel} onClose={() => { setModal(null); }} />}
      {modal?.kind === "classify" && sel && <ClassifyModal j={sel} onClose={() => { setModal(null); }} />}
    </Page>
  );
}

/** The demo's Plans tab (fixture plans). */
function PlansDemo() {
  const toast = useToast();
  const [plan, setPlan] = useState(plans[0]);
  return (
    <div className="split-rev">
      <Card title="Recurring plans" className="self-start"><div className="flex flex-col gap-2">{plans.map((p) => <ListRow key={p.id} selected={plan.id === p.id} onClick={() => { setPlan(p); }}><div><b className="text-[13px]">{p.id}</b><div className="text-[11px] text-muted-foreground">{p.name}</div></div></ListRow>)}</div></Card>
      <Card title={plan.name} sub={plan.rule} action={<Btn size="sm" variant="primary" onClick={() => { toast("CONFLICT — an occurrence already exists for this period", "warn"); }}>Generate job</Btn>}>
        <SummaryList items={[["Plan", plan.id], ["Unit", plan.unit], ["Rule", plan.rule], ["Delivery", plan.delivery], ["Client notice", "1 month before each visit · origin “Periodic plan”"]]} />
        <div className="mt-3"><Banner>Generated visits get a fixed time and go straight to assignment / offer. The client can “Request another time” with 3 options — that sends the visit back to triage like a client request (IR113).</Banner></div>
      </Card>
    </div>
  );
}

// the technician's answer on a row, and in the detail with its time; no answer yet is awaiting acceptance
const ACK_WORD = new Map([["accepted", "accepted"], ["cant_make", "can’t make it"]]);
function techAnswer(j: Job): string {
  if (j.techAck?.status === "accepted") return `accepted ${j.techAck.at ?? ""}`;
  return j.techAck?.status === "cant_make" ? "can’t make this time" : "awaiting acceptance";
}
// the reason dialog's title and done message; reassigning names the job
const REASON_TEXT = new Map([["rework", { title: "Return for rework", done: "Returned for rework" }], ["hold", { title: "Put on hold", done: "Job put on hold" }]]);
function rowLine(j: Job) {
  if (j.followUpClass === "pending") return `Follow-up of ${j.followUpOf ?? "—"} · classify by 09-23 11:05`;
  switch (j.status) {
    case "requested": { return j.declined ? `Client declined · round ${String(j.round)} · ${String(j.preferred.length)} new times` : `${String(j.preferred.length)} preferred times · book one or propose`;
    }
    case TIME_PROPOSED: { return `Proposed ${fmt(j.proposal?.slot)} · reply by ${j.proposal?.replyBy ?? "—"}`;
    }
    case "offered": { return j.partnerProposal?.status === "pending" ? `${j.contractor ?? "—"} proposes ${fmt(j.partnerProposal.slot)} · needs client OK` : `Offer to ${j.contractor ?? "—"} · ${fmt(j.scheduled)}`;
    }
    case "accepted": { return `${j.contractor ?? "—"} accepted · assign technician`;
    }
    case "assigned": { const via = j.delivery === CONTRACTOR ? `${j.contractor ?? "—"} · ` : "Internal · ";
      return `${via}${j.technician ?? "—"} · ${ACK_WORD.get(j.techAck?.status ?? "") ?? "awaiting acceptance"}`;
    }
    default: { return `${(j.delivery === CONTRACTOR ? j.contractor : "Internal") ?? "—"} · ${j.technician ?? "—"} · ${fmt(j.scheduled)}`;
    }
  }
}

function JobDetail({ j, open }: Readonly<{ j: Job; open: (m: { kind: "book"; slot: Slot } | { kind: "propose" } | { kind: "reason"; what: "rework" | "hold" | "reassign" } | { kind: "classify" }) => void }>) {
  const toast = useToast();
  const agreedBy = j.origin === "plan" ? "from plan" : "client-approved";
  const fits = j.preferred.map((item) => fitFor(item));
  const isAnyFit = fits.some((f) => f.fits !== "none");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card title={<span className="flex flex-wrap items-center gap-2">{j.id} · {j.unit} <JobStatusBadge s={j.status} /><OriginBadge origin={j.origin} /></span>} sub={`${j.type} · ${j.customer} · ${j.loc}${j.planId ? ` · ${j.planId} (${j.planVisit ?? "—"})` : ""}`} action={<div className="flex gap-2"><Btn size="sm" onClick={() => { open({ kind: "reason", what: "hold" }); }}>Hold…</Btn><Btn size="sm" variant="danger" onClick={() => { jobActions.cancel(j.id, "cancelled by HQ"); toast("Job cancelled", "warn"); }}>Cancel…</Btn></div>}>
        <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>
          {[["Symptom", j.symptom], ["Needs", j.type === "Periodic" ? "General maintenance" : "Refrigerant handling · 2 h"], ["Scheduled", j.scheduled ? longDate(j.scheduled) : "not booked"], ["Contact", "9:00–18:00 · call before arriving"]].map(([k, v]) => <div key={k} className="rounded-xl bg-surface2 p-3"><div className="text-[11px] text-muted-foreground">{k}</div><div className="text-[13px] font-semibold">{v}</div></div>)}
        </div>
      </Card>

      {j.followUpOf && (
        <Card tone="warn" title={<span className="inline-flex items-center gap-1.5"><Icon name="undo" />{j.followUpClass === "pending" ? "Follow-up request — classify within 1 business day" : `Follow-up of ${j.followUpOf}`}</span>} action={j.followUpClass === "pending" ? <Badge tone="warn">Pending classification</Badge> : <Badge tone={j.followUpClass === "rework" ? "ok" : "primary"}>{j.followUpClass === "rework" ? "Rework (free)" : "New request"}</Badge>}>
          <SummaryList items={[
            ["Created by", `customer-a · “Report a problem” on ${j.followUpOf} (Client app)`],
            ["Client’s report", j.symptom],
            ["Original job", `${j.followUpOf} · completed · report accepted`],
            ["Preferred visit", j.preferred[0] ? longDate(j.preferred[0]) : "—"],
            ...(j.followUpReason ? [["Reason", j.followUpReason] as [string, string]] : []),
          ]} />
          {j.followUpClass === "pending" && <>
            <div className="grid-fluid mt-3" style={{ ["--min" as string]: "220px" }}>
              <div className="rounded-xl border border-line bg-surface p-3"><b className="text-[13px]">Rework (free)</b><p className="text-xs text-muted-foreground">Linked to {j.followUpOf}. No charge for the client; counts against the first-time-fix KPI of the original technician / contractor.</p></div>
              <div className="rounded-xl border border-line bg-surface p-3"><b className="text-[13px]">New request</b><p className="text-xs text-muted-foreground">A separate, billable job; {j.followUpOf} stays closed.</p></div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2"><span className="text-[11px] text-muted-foreground">Set once with a reason (jobs.classifyFollowUp). Until then the client sees “Under HQ review”.</span><Btn variant="primary" onClick={() => { open({ kind: "classify" }); }}>Classify…</Btn></div>
          </>}
        </Card>
      )}

      {j.status === "requested" && j.followUpClass !== "pending" && (
        <>
          {j.declined && <Banner tone="crit" icon="error"><b>Client declined the proposed time · {j.declined.at}</b><br />Reason: {j.declined.reason}{j.declined.comment ? ` — “${j.declined.comment}”` : ""}. Held capacity was released.</Banner>}
          <Card title={`Client’s preferred times${j.round > 1 ? ` (round ${String(j.round)})` : ""} — book one of these`} sub="Availability: qualification + overlap + travel">
            <DataTable rowKey={(r) => String(r.i)} rows={j.preferred.map((s, i) => ({ s, i, f: fits[i] })).filter((r): r is typeof r & { f: NonNullable<typeof r.f> } => r.f !== undefined)} cols={[
              { key: "r", label: "Rank", render: (r) => <Rank i={r.i} /> },
              { key: "t", label: "Time", render: (r) => <b>{longDate(r.s)}</b> },
              { key: "h", label: "HQ technicians", render: (r) => <span className="text-xs text-muted-foreground">{r.f.hq}</span>, hideBelow: "md" },
              { key: "c", label: "Contractors", render: (r) => <span className="text-xs text-muted-foreground">{r.f.partner}</span>, hideBelow: "md" },
              { key: "f", label: "Fit", render: (r) => r.f.fits === "none" ? <Badge tone="crit">No fit</Badge> : <Badge tone="ok">Fits</Badge> },
              { key: "a", label: "Action", render: (r) => <Btn size="sm" variant={r.f.fits === "none" ? "secondary" : "primary"} disabled={r.f.fits === "none"} onClick={() => { open({ kind: "book", slot: r.s }); }}>Use this time</Btn> },
            ]} />
            <p className="mt-2 text-[11px] text-muted-foreground">“Use this time” books with the time locked. HQ cannot book a time outside the client’s preferred times without the client’s approval.</p>
          </Card>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#f5c473] bg-[#fff8ec] p-4">
            <div className="min-w-0 flex-1"><b className="text-warn">{isAnyFit ? "Prefer another time?" : "None of the times works — propose another time"}</b><p className="text-xs">Earliest fits: Thu 10-01 10:00–12:00 (contractor-a · tech-external-a) · Thu 10-01 14:00–16:00 (tech-internal-a). Nothing is booked until the client accepts.</p></div>
            <Btn variant={isAnyFit ? "secondary" : "primary"} onClick={() => { open({ kind: "propose" }); }}>Propose another time…</Btn>
          </div>
        </>
      )}

      {j.status === TIME_PROPOSED && j.proposal && (
        <Card tone="warn" title={j.proposal.by === CONTRACTOR ? "Partner’s time sent to the client — waiting" : "Proposal sent — waiting for the client"} action={<Badge tone="warn">Reply by {j.proposal.replyBy}</Badge>}>
          <SummaryList items={[["Proposed time", longDate(j.proposal.slot)], ["Held capacity", `${j.proposal.who} — booked automatically when the client accepts`], ["Message", `“${j.proposal.message}”`], ["Client", "Notified in the Client app · reminder 24 h before the deadline"]]} />
          <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn variant="danger" onClick={() => { jobActions.withdraw(j.id); toast("Proposal withdrawn", "warn"); }}>Withdraw proposal</Btn><Btn onClick={() => { open({ kind: "propose" }); }}>Edit proposal…</Btn><Btn onClick={() => { toast("Reminder sent to the client"); }}>Remind client</Btn></div>
          <p className="mt-2 text-[11px] text-muted-foreground">Accept → booked with the held partner (no extra HQ step). Decline → back to Requested with the client’s reason and new times. No reply → stays Requested and a “Call the client” task is created.</p>
        </Card>
      )}

      {(j.status === "offered" || j.status === "accepted" || j.status === "assigned" || j.status === IN_PROGRESS) && (
        <Card title={j.delivery === CONTRACTOR ? "Delivery · offer to contractor" : "Delivery · internal"}>
          <SummaryList items={[
            ["Agreed time", j.scheduled ? `${longDate(j.scheduled)} (${agreedBy})` : "—"],
            ...(j.delivery === CONTRACTOR ? [["Contractor", `${j.contractor ?? "—"} · ${j.status === "offered" ? "offer open · expires 09-25 12:00" : "accepted"}`] as [string, string]] : []),
            ["Technician", j.technician ? `${j.technician} · ${techAnswer(j)}` : "not assigned yet"],
          ]} />
          {j.techAck?.status === "cant_make" && <div className="mt-3"><Banner tone="warn" action={<span className="flex gap-2">{j.delivery === "internal" && <Btn size="sm" onClick={() => { open({ kind: "reason", what: "reassign" }); }}>Reassign…</Btn>}<Btn size="sm" variant="primary" onClick={() => { open({ kind: "propose" }); }}>Propose another time…</Btn></span>}>{j.technician}: “{j.techAck.reason}”{j.techAck.alt ? ` · could do ${j.techAck.alt}` : ""}. Any new time needs the client’s approval.</Banner></div>}
        </Card>
      )}

      {j.status === "offered" && j.partnerProposal?.status === "pending" && (
        <Card tone="warn" title={<span className="inline-flex items-center gap-1.5"><Icon name="swap" />{`${j.contractor ?? "—"} proposes a different time`}</span>} action={<Badge tone="warn">Needs client approval</Badge>}>
          <SummaryList items={[["Agreed with client", <s key="s" className="text-muted-foreground">{fmt(j.scheduled)}</s>], ["Proposed by contractor", <b key="b">{longDate(j.partnerProposal.slot)} · {j.partnerProposal.tech}</b>], ["Reason", `“${j.partnerProposal.reason}” — ${j.contractor ?? "—"}, ${j.partnerProposal.sentAt}`]]} />
          <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn onClick={() => { toast("Use “+ New job › Offer” to choose another contractor (demo)"); }}>Offer to another contractor…</Btn><Btn onClick={() => { jobActions.keepTime(j.id); toast("Agreed time kept"); }}>Keep {fmt(j.scheduled)} · ask again</Btn><Btn variant="primary" onClick={() => { jobActions.forwardPartner(j.id, "09-25 12:00"); toast("Sent to the client for approval"); }}>Send to client for approval</Btn></div>
          <p className="mt-2 text-[11px] text-muted-foreground">An agreed time never changes without the client’s OK. The offer stays reserved for {j.contractor} while the client decides.</p>
        </Card>
      )}

      {j.status === "submitted" && (
        <Card title="Work report · version 1" sub={`Submitted by ${j.technician ?? "—"}`}>
          <SummaryList items={[["Filter cleaned", "Normal"], ["Drain line", "Normal"], ["Refrigerant pressure", "Normal · 412 kPa"], ["Airflow", "Needs attention · reduced on Low"]]} />
          {j.delivery === CONTRACTOR ? <p className="mt-2 text-xs text-muted-foreground">Outsourced job — the contractor reviews first; HQ reviews only on escalation.</p> : <>
            <p className="mt-2 text-xs text-ok">You did not contribute to this report, so you can review it (self-approval is rejected).</p>
            <div className="mt-3 flex flex-wrap gap-2"><Btn variant="primary" onClick={() => { toast("Report accepted — job completed"); }}>Accept report</Btn><Btn onClick={() => { open({ kind: "reason", what: "rework" }); }}>Return for rework…</Btn></div>
          </>}
        </Card>
      )}

      <Card title="History"><Timeline items={j.history.slice(-6).map((h) => ({ time: h.at, title: h.text }))} /></Card>
      <Card title="Costs" action={<Btn size="sm" onClick={() => { toast("Cost line added"); }}><Icon name="add" /> Add cost line</Btn>}>
        <SummaryList items={[["Estimate", "Labour 80.00 MYR · Parts 25.00 MYR"], ["Actual", "80.00 MYR + 6.20 USD"]]} />
        <p className="mt-1 text-[11px] text-muted-foreground">Totals are shown per currency — never converted.</p>
      </Card>
    </div>
  );
}

function BookModal({ j, slot, onClose }: Readonly<{ j: Job; slot: Slot; onClose: () => void }>) {
  const toast = useToast();
  const f = fitFor(slot);
  const [d, setD] = useState<"internal" | "contractor">(f.fits === "both" || f.fits === "internal" ? "internal" : CONTRACTOR);
  return (
    <Modal open onClose={onClose} title={`Book ${j.id}`} footer={<><Btn onClick={onClose}><Icon name="arrowLeft" /> Back</Btn><Btn variant="primary" onClick={() => { jobActions.book(j.id, slot, d, d === "internal" ? "tech-internal-a" : CONTRACTOR_A); toast(d === "internal" ? "Assigned — technician notified" : "Offer sent to contractor-a"); onClose(); }}>{d === "internal" ? "Assign" : "Send offer"}</Btn></>}>
      <p className="text-xs text-muted-foreground">{j.type} · {j.unit} · {j.customer} · {j.origin === "plan" ? "Periodic plan" : "Client request"}</p>
      <Field label="Visit time · from the client" hint="Cannot be edited here. Need another time? Close and use “Propose another time…” — the client must accept it."><div className="rounded-control border border-line bg-surface2 px-3 py-2 text-[13px] font-semibold"><Icon name="locked" /> {longDate(slot)}</div></Field>
      <Field label="Who does the work" hint={f.fits === CONTRACTOR ? "No qualified HQ technician is free at this time — offer to a contractor." : undefined}><Choice value={d} onChange={setD} options={[...(f.fits === CONTRACTOR ? [] : [{ id: "internal" as const, label: "Assign internally" }]), { id: "contractor" as const, label: "Offer to contractor" }]} /></Field>
      {d === "internal" ? (
        <Field label="Technician" hint="Only members with valid qualifications for the whole slot are listed"><MockSearchSelect label="Technician" options={["tech-internal-a · Available"]} /></Field>
      ) : (
        <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>
          <Field label="Contractor organization"><MockSearchSelect label="Contractor organization" options={[CONTRACTOR_A, "contractor-b"]} /></Field>
          <Field label="Offer expires at"><Input defaultValue="2026-09-25 12:00" /></Field>
          <Field label="Access valid from"><Input defaultValue={`${slot.date} 00:00`} /></Field>
        </div>
      )}
      <Banner>{d === "internal" ? "The technician must accept the assignment." : "contractor-a can Accept, Decline or Propose another time — a different time always goes back to the client."}</Banner>
    </Modal>
  );
}

function ProposeModal({ j, onClose }: Readonly<{ j: Job; onClose: () => void }>) {
  const toast = useToast();
  const [date, setDate] = useState("2026-10-01");
  const [win, setWin] = useState(TEXT_10_00_12_00);
  const [who, setWho] = useState("contractor-a · tech-external-a");
  const [messageText, setMessageText] = useState("All qualified technicians are booked Sep 28–30. The earliest free slot is Thursday morning. Sorry for the wait.");
  const [tried, setTried] = useState(false);
  const isPre = j.preferred.some((s) => s.date === date && s.win === win);
  return (
    <Modal open onClose={onClose} title="Propose another time to the client" footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { setTried(true); if (!messageText.trim() || isPre) { return; } jobActions.propose(j.id, { date, win }, who, messageText.trim(), "09-24 18:00"); toast("Proposal sent — waiting for the client"); onClose(); }}>Send proposal</Btn></>}>
      <p className="text-xs text-muted-foreground">{j.id} · {j.customer} · {j.unit}</p>
      <div className="rounded-xl border-2 border-primary bg-primary-soft/50 p-3">
        <div className="mb-2 flex items-center justify-between"><b className="text-[13px] text-primary">Option A</b><Badge tone="ok">Fits · capacity held</Badge></div>
        <div className="grid-fluid" style={{ ["--min" as string]: "160px" }}>
          <Field label="Date"><Input type="date" value={date} onChange={(e) => { setDate(e.target.value); }} /></Field>
          <Field label="Window"><Select value={win} onChange={(e) => { setWin(e.target.value); }}>{["09:00–11:00", TEXT_10_00_12_00, "14:00–16:00"].map((w) => <option key={w}>{w}</option>)}</Select></Field>
        </div>
        <Field label="Who does it" className="mt-2"><Select value={who} onChange={(e) => { setWho(e.target.value); }}><option>contractor-a · tech-external-a</option><option>tech-internal-a</option></Select></Field>
        {isPre && <p className="mt-1 flex items-center gap-1 text-xs text-crit"><Icon name="error" />This is one of the client’s own times — book it directly instead.</p>}
      </div>
      <Field label="Message to the client · required" error={tried && !messageText.trim() ? "A message is required" : undefined}><Textarea value={messageText} onChange={(e) => { setMessageText(e.target.value); }} /></Field>
      <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}><Field label="Reply by"><Select><option>09-24 18:00 (48 h)</option><option>09-23 18:00 (24 h)</option></Select></Field><Field label="If no reply"><Select><option>Keep “Requested” and call the client</option></Select></Field></div>
      <Banner>The client sees “Time proposed” with Accept / Decline. Accept → booked automatically with the held partner. Decline → the client sends new times. Held capacity is released on decline or timeout.</Banner>
    </Modal>
  );
}

function NewJobModal({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: (id: string) => void }>) {
  const toast = useToast();
  const [sym, setSym] = useState("");
  const [slots, setSlots] = useState<Slot[]>([{ date: "2026-10-05", win: TEXT_10_00_12_00 }, { date: "2026-10-06", win: "14:00–16:00" }, { date: "2026-10-07", win: "09:00–11:00" }]);
  const [tried, setTried] = useState(false);
  const errorText = tried ? preferredError(slots) : undefined;
  return (
    <Modal open onClose={onClose} title="New maintenance job" footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { setTried(true); if (sym.trim().length < 10 || preferredError(slots)) { return; } const id = jobActions.create({ unitId: "unit-online-rto", unit: "Bedroom AC", loc: "Home A › 1F › Bedroom", type: "Reactive", symptom: sym.trim(), preferred: slots }); toast(`${id} created as Requested`); onDone(id); }}>Create as requested</Btn></>}>
      <Field label="Customer · unit"><MockSearchSelect label="Customer · unit" options={["customer-a · Bedroom AC (unit-online-rto)"]} /></Field>
      <Field label="Symptom / scope (10+ characters)" error={tried && sym.trim().length < 10 ? "Enter at least 10 characters" : undefined}><Textarea value={sym} onChange={(e) => { setSym(e.target.value); }} placeholder="Customer called: unit leaks water at night." /></Field>
      <PreferredSlotsInput value={slots} onChange={setSlots} error={errorText} label="Customer’s preferred times (asked on the phone)" hint="Same rule as client requests: book one of these, or propose another time for the customer to accept." />
      <p className="text-[11px] text-muted-foreground">Periodic visits are created from Plans, not here.</p>
    </Modal>
  );
}

function ClassifyModal({ j, onClose }: Readonly<{ j: Job; onClose: () => void }>) {
  const toast = useToast();
  const [cls, setCls] = useState<"rework" | "new_request">("rework");
  const [r, setR] = useState("");
  const [tried, setTried] = useState(false);
  const isBad = !r.trim() || r.length > 1000;
  return (
    <Modal open onClose={onClose} title="Classify follow-up request" footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { setTried(true); if (isBad) { return; } const e = jobActions.classifyFollowUp(j.id, cls, r); if (e) { toast(e, "warn"); return; } toast(cls === "rework" ? "Classified as rework (free) — book the client’s preferred visit" : "Classified as a new request — book it like any client request"); onClose(); }}>Classify</Btn></>}>
      <p className="text-xs text-muted-foreground">{j.id} · {j.customer} · {j.unit} — follow-up of {j.followUpOf}</p>
      <Field label="Classification · required"><Choice value={cls} onChange={setCls} options={[{ id: "rework", label: "Rework (free)" }, { id: "new_request", label: "New request" }]} /></Field>
      <Field label="Reason · required (1–1000 characters)" error={tried && isBad ? "A reason is required (1–1000 characters)" : undefined}><Textarea value={r} onChange={(e) => { setR(e.target.value); }} placeholder={`Drain pan still overflowing — same leak as ${j.followUpOf ?? "—"}.`} /></Field>
      <Banner>Set once — cannot be changed later. The job stays “Requested” and is booked like any client request; the client sees “Rework (free)” or “New request” instead of “Under HQ review”.</Banner>
    </Modal>
  );
}

function ReasonModal({ what, j, onClose }: Readonly<{ what: "rework" | "hold" | "reassign"; j: Job; onClose: () => void }>) {
  const toast = useToast();
  const [r, setR] = useState("");
  const [tried, setTried] = useState(false);
  const known = REASON_TEXT.get(what);
  const title = known?.title ?? `Reassign ${j.id}`;
  const done = known?.done ?? "Reassigned — tech-internal-b must accept";
  return (
    <Modal open onClose={onClose} title={title} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => { setTried(true); if (!r.trim()) { return; } if (what === "reassign" && j.scheduled) { jobActions.book(j.id, j.scheduled, "internal", "tech-internal-b"); } toast(done, "warn"); onClose(); }}>Confirm</Btn></>}>
      {what === "reassign" && <Field label="New technician (same agreed time)"><MockSearchSelect label="New technician (same agreed time)" options={["tech-internal-b · Available"]} /></Field>}
      <Field label="Reason (required)" error={tried && !r.trim() ? "A reason is required" : undefined}><Textarea value={r} onChange={(e) => { setR(e.target.value); }} /></Field>
    </Modal>
  );
}

const contractors = nonEmpty([
  { id: CONTRACTOR_A, area: "KL, Selangor · 2 technicians", st: "Active" },
  { id: "contractor-b", area: "Penang · 3 technicians", st: "Active" },
  { id: "contractor-c", area: "Johor · offers suspended 09-20", st: "Suspended" },
]);
function Contractors() {
  const toast = useToast();
  const [sel, setSel] = useState(contractors[0]);
  const [list, setList] = useState<(typeof contractors)[number][]>(contractors);
  return (
    <div className="split-rev">
      <Card title="Contractors" action={<Btn size="sm" onClick={() => { toast("Add contractor (demo)"); }}><Icon name="add" /> Add contractor</Btn>} className="self-start">
        <div className="flex flex-col gap-2">{list.map((c) => <ListRow key={c.id} selected={sel.id === c.id} onClick={() => { setSel(c); }}><div className="min-w-0 flex-1"><b className="text-[13px]">{c.id}</b><div className="text-[11px] text-muted-foreground">{c.area}</div></div><Badge tone={c.st === "Active" ? "ok" : "crit"}>{c.st}</Badge></ListRow>)}</div>
        <p className="mt-2 text-[11px] text-muted-foreground">Contractor companies are partners, not users — their staff accounts are managed in Access & roles.</p>
      </Card>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="grid-fluid" style={{ ["--min" as string]: "150px" }}>
          <Kpi label="Offer acceptance" value="92 %" sub="23 / 25 offers · 90 d" /><Kpi label="Arrival in window" value="96 %" sub="target ≥ 95 %" /><Kpi label="Report accepted first time" value="84 %" tone="warn" sub="below 90 % target" /><Kpi label="Customer rating" value="4.6" icon="star" sub="12 ratings (Client)" /><Kpi label="Rework rate" value="8 %" sub="2 of 25 jobs" />
        </div>
        <div className="split">
          <Card title={sel.id} action={<span className="flex gap-2"><Btn size="sm">Edit</Btn><Btn size="sm" variant="danger" onClick={() => { setList((l) => l.map((c) => (c.id === sel.id ? { ...c, st: c.st === "Active" ? "Suspended" : "Active" } : c))); toast(sel.st === "Active" ? "Offers suspended — existing jobs continue" : "Offers resumed", "warn"); }}>{list.find((c) => c.id === sel.id)?.st === "Active" ? "Suspend offers" : "Resume offers"}</Btn></span>}>
            <SummaryList items={[["Registration", "SSM 202301012345 (fictional)"], ["Service areas", "Kuala Lumpur, Selangor"], ["Delegation period", "2026-04-01 – 2027-03-31"], ["Contact", "ops@contractor-a.example"], ["Insurance", "valid to 2027-01-31"]]} />
            <p className="mt-3 text-[13px] font-bold">Rate card rc-{sel.id} v3 (from 2026-07-01)</p>
            <SummaryList items={[["Periodic inspection (per unit)", "380.00 MYR"], ["Repair — base visit", "450.00 MYR + parts"], ["Emergency call-out (< 4 h)", "650.00 MYR"], ["Rework deduction (2nd return)", "− 120.00 MYR"]]} />
          </Card>
          <Card title="Technicians & certificates">
            <SummaryList items={[["tech-external-a", <Badge key="1" tone="warn">1 expiring · 10-15</Badge>], ["tech-external-a2", <Badge key="2" tone="ok">Valid</Badge>], ["tech-external-b", <Badge key="3" tone="muted">Expired</Badge>]]} />
            <div className="mt-3"><Banner>Certificates uploaded by the contractor need HQ verification before they count.</Banner></div>
            <div className="mt-3"><Btn size="sm" disabled>Verify uploads (0)</Btn></div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Sla() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid-fluid" style={{ ["--min" as string]: "170px" }}>
        <Kpi label="Response ≤ 4 h" value="94 %" tone="warn" sub="target 95 %" /><Kpi label="Arrival in window" value="96 %" sub="target 95 %" /><Kpi label="First-time fix" value="86 %" sub="target 85 %" /><Kpi label="Avg. customer rating" value="4.5" icon="star" sub="27 ratings" /><Kpi label="Open & overdue" value="1" tone="crit" sub="1 breach this week" />
      </div>
      <Card title="Customers" action={<span className="flex gap-2"><Btn size="sm">Edit SLA targets</Btn><Btn size="sm">Export CSV</Btn></span>}>
        <DataTable rowKey={(r) => r.c} rows={[{ c: "customer-a", sub: "Home A, Office A · 5 units", jobs: 18, resp: "95 %", arr: "97 %", ftf: "88 %", rate: "4.6", od: 0, st: "On track" }, { c: "customer-b", sub: "2 properties · 9 units", jobs: "—", resp: "89 %", arr: "92 %", ftf: "78 %", rate: "4.1", od: 1, st: "At risk" }]} cols={[
          { key: "c", label: "Customer", render: (r) => <div><b>{r.c}</b><div className="text-[11px] text-muted-foreground">{r.sub}</div></div> }, { key: "j", label: "Jobs", render: (r) => r.jobs }, { key: "r", label: "Response ≤ 4 h", render: (r) => r.resp }, { key: "a", label: "Arrival", render: (r) => r.arr, hideBelow: "sm" }, { key: "f", label: "First-time fix", render: (r) => r.ftf, hideBelow: "sm" }, { key: "ra", label: "Rating", render: (r) => r.rate, hideBelow: "sm" }, { key: "o", label: "Overdue", render: (r) => (r.od ? <Badge tone="crit">{r.od}</Badge> : "0") }, { key: "s", label: "Status", render: (r) => <Badge tone={r.st === "On track" ? "ok" : "warn"}>{r.st}</Badge> },
        ]} />
        <p className="mt-2 text-[11px] text-muted-foreground">Response = request → offer accepted. Arrival = technician check-in inside the work window. First-time fix = report accepted without rework and no repeat job on the unit within 30 days.</p>
      </Card>
      <Card title="Recent breaches">
        <DataTable rowKey={(r) => r.j} rows={[{ j: "job-a11", d: "customer-b · offer re-sent, response 6 h 10 min (target 4 h)", k: "Response" }, { j: "job-p07", d: "customer-a · report returned twice → not first-time fix", k: "First-time fix" }, { j: "job-p12", d: "customer-b · check-in 13:40, window 13:00–17:00", k: "OK" }]} cols={[
          { key: "j", label: "Job", render: (r) => <b>{r.j}</b> }, { key: "d", label: "Detail", render: (r) => r.d }, { key: "k", label: "Measure", render: (r) => <Badge tone={r.k === "OK" ? "ok" : "crit"}>{r.k}</Badge> },
        ]} />
      </Card>
    </div>
  );
}
