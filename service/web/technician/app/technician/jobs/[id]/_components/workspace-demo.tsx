"use client";
const EVAPORATOR_COIL = "Evaporator coil";
const NOT_APPLICABLE = "not_applicable";
const IN_PROGRESS = "In progress";
const NOT_INSPECTED = "not_inspected";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Banner, Btn, Card, Choice, DataTable, Field, Input, Modal, Page, Select, SummaryList, Tabs, Textarea, UtilizationBar, cx, useToast, Plain, type Tone, MockSearchSelect } from "@ac/web/components/ui";
import { OriginBadge } from "@ac/web/components/JobBits";
import { type Job, fmt, jobActions, longDate, useJobs } from "@ac/web/lib/jobs";
import { Icon } from "@ac/web/components/Icon";
import { lookup } from "@ac/web/lib/lookup";

const groups: Record<string, string[]> = {
  indoor: ["Filter", EVAPORATOR_COIL, "Blower motor", "Blower fan", "Drain pipe", "Drain pan", "Outlet", "Louver"],
  outdoor: ["Compressor", "Condenser coil", "Fan motor", "Refrigerant line", "Service valve"],
  electrical: ["Wiring insulation", "Capacitor", "Breaker", "Terminals", "Grounding"],
};
type GroupTab = "indoor" | "outdoor" | "electrical";
const groupTabs: { id: GroupTab; label: string }[] = [{ id: "indoor", label: "Indoor (8)" }, { id: "outdoor", label: "Outdoor (5)" }, { id: "electrical", label: "Electrical (5)" }];

// The Phase 1A demo view (shared job store and fixture rows) of the job workspace; the page renders it outside DATA_SOURCE=API.
export function WorkspaceDemo({ id }: { id: string }) {
  const live = useJobs().find((j) => j.id === id && j.technician === "tech-external-a" && !["job-contractor-a", "job-t07", "job-p05", "job-p09"].includes(j.id));
  return live ? <LiveAssignment j={live} /> : <Workspace id={id} />;
}

const reasonIds = ["training", "overrun", "sick", "other"] as const;
type Reason = (typeof reasonIds)[number];
const reasonLabel: Record<Reason, string> = { training: "Training / course", overrun: "Another job runs over", sick: "Sick", other: "Other" };

/** Assignment from the shared store (IR113): accept (受領) or “can’t make this time”. */
function LiveAssignment({ j }: Readonly<{ j: Job }>) {
  const toast = useToast();
  const [cant, setCant] = useState(false);
  const [reason, setReason] = useState<Reason>("other");
  const [comment, setComment] = useState("");
  const [alt, setAlt] = useState("Fri 10-02 14:00–16:00");
  const [tried, setTried] = useState(false);
  const ack = j.techAck?.status ?? "pending";
  // the contractor coordinates its own jobs; HQ does the others, and a contractor job no contractor has taken yet
  const coord = j.delivery === "contractor" && j.contractor ? j.contractor : "HQ";
  return (
    <Page>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground"><Link href="/technician" className="font-semibold text-primary"><Icon name="arrowLeft" /> Overview</Link><b className="text-ink">{j.id} · {j.unit} — {ack === "pending" ? "new assignment" : "assigned"}</b></div>
      {ack === "accepted" && <Banner tone="ok">You accepted this assignment. Start job (with check-in) unlocks at the start of the window on {j.scheduled?.date.slice(5)}.</Banner>}
      {ack === "cant_make" && <Banner tone="warn">You told {coord} you can’t make it (“{j.techAck?.reason}”). They will reassign the job or ask the client for a new time.</Banner>}
      <div className="split">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Inspection checklist" sub="Read-only until you accept and the work window opens."><p className="text-xs text-muted-foreground">Indoor (8) · Outdoor (5) · Electrical (5) — all results start empty.</p></Card>
          <Card title="Job & unit" action={<Link className="text-xs font-semibold text-primary" href={`/technician/units/${j.unitId}`}>Unit <Icon name="arrowRight" /></Link>}><SummaryList items={[["Window", j.scheduled ? longDate(j.scheduled) : "—"], ["Site", `${j.customer} · ${j.loc}`], ["Access", "Security desk · show job ID"], ["Unit", `${j.unitId} · Split 2.5 kW`], ["Request", `“${j.symptom}”`]]} /></Card>
        </div>
        <Card title={ack === "pending" ? "New assignment — please accept" : "Job — assigned to you"} className="self-start">
          <SummaryList items={[["Job", `${j.type} · ${j.customer} · ${j.unitId}`], ["Origin", <OriginBadge key="o" origin={j.origin} />], ["Visit time", <b key="v">{j.scheduled ? longDate(j.scheduled) : "—"}</b>], ["Assigned by", coord], ["Agreed with", j.origin === "plan" ? "periodic plan (client notified)" : "the client (via HQ)"]]} />
          <div className="mt-3"><Banner>Accepting tells {coord === "HQ" ? "HQ" : `${coord} and HQ`} that you will attend at this time. The client then sees your name.</Banner></div>
          {ack === "pending" && <div className="mt-3 flex flex-col gap-2"><Btn variant="primary" onClick={() => { jobActions.techAccept(j.id); toast("Assignment accepted"); }}><Icon name="check" />Accept assignment</Btn><Btn variant="danger" onClick={() => { setCant(true); }}>Can’t make this time…</Btn></div>}
          {ack === "accepted" && <div className="mt-3"><Btn variant="primary" disabled className="w-full">Start job (opens check-in)</Btn></div>}
        </Card>
      </div>
      <Modal open={cant} onClose={() => { setCant(false); }} title="Can’t make this time" footer={<><Btn onClick={() => { setCant(false); }}>Cancel</Btn><Btn variant="primary" onClick={() => { setTried(true); if (!comment.trim()) { return; }
    jobActions.techCantMake(j.id, `${reasonLabel[reason]} · ${comment.trim()}`, alt); setCant(false); toast(`Sent to ${coord}`, "warn"); }}>Send to {coord}</Btn></>}>
        <p className="text-xs text-muted-foreground">{j.id} · {fmt(j.scheduled)} · assigned by {coord}</p>
        <Field label="Reason"><Choice value={reason} onChange={setReason} options={reasonIds.map((id) => ({ id, label: reasonLabel[id] }))} /></Field>
        <Field label="Comment (required)" error={tried && !comment.trim() ? "Tell your coordinator why" : undefined}><Input value={comment} onChange={(e) => { setComment(e.target.value); }} placeholder="Medical appointment on 10-01 morning." /></Field>
        <Field label="A time you could do instead (optional)"><Select value={alt} onChange={(e) => { setAlt(e.target.value); }}><option>Fri 10-02 14:00–16:00</option><option>Mon 10-05 10:00–12:00</option><option value="">—</option></Select></Field>
        <Banner>{coord} reassigns the job or proposes a new time — the client must approve any change. Until then the job stays on your list as “Can’t make it”.</Banner>
      </Modal>
    </Page>
  );
}

// the demo jobs' starting status (others are in progress) and the badge tone of a status (others warn)
const DEMO_STATUS = new Map([["job-t07", "Assigned"], ["job-p09", "Submitted"]]);
const STATUS_TONE = new Map<string, Tone>([["Submitted", "ok"], ["Assigned", "primary"]]);
// a chosen result's colours: attention warns, normal is ok, the others are plain choices
const CHOSEN = new Map<string, string>([["attention", "border-warn bg-warn-soft text-warn"], ["normal", "border-ok bg-ok-soft text-ok"]]);
function Workspace({ id }: Readonly<{ id: string }>) {
  type R = "normal" | "attention" | "not_inspected" | "not_applicable" | null;
  const toast = useToast();
  // URL key `tab` selects the checklist group (SCR-T04: indoor default · outdoor · electrical, IR115).
  const sp = useSearchParams();
  const initialTab = sp.get("tab");
  const [tab, setTab] = useState<GroupTab>(initialTab === "outdoor" || initialTab === "electrical" ? initialTab : "indoor");
  const selectTab = (t: "indoor" | "outdoor" | "electrical") => {
    setTab(t);
    const u = new URL(location.href);
    u.searchParams.set("tab", t);
    history.replaceState(null, "", u);
  };
  const [res, setRes] = useState<Record<string, R>>({ Filter: "attention", "Evaporator coil": "normal", "Blower motor": "normal", "Blower fan": "normal", "Drain pipe": "normal", "Drain pan": "normal", Outlet: NOT_APPLICABLE });
  const [why, setWhy] = useState<Record<string, string>>({ Filter: "heavy dust buildup, recommend replacement", Outlet: "no accessible outlet in this installation" });
  const [readings, setReadings] = useState([["Supply air temperature", "14.2", "°C", EVAPORATOR_COIL], ["Return air temperature", "25.8", "°C", EVAPORATOR_COIL], ["Filter pressure drop", "118", "Pa", "Filter"], ["Blower motor current", "1.9", "A", "Blower motor"]]);
  const setCell = (row: number, col: number, value: string) => { setReadings((rs) => rs.map((x, a) => (a === row ? x.map((y, b) => (b === col ? value : y)) : x))); };
  const [work, setWork] = useState("Cleaned filter, inspected coil and blower — all normal except filter (dust buildup, recommend replacement). No parts used yet.");
  const [status, setStatus] = useState(DEMO_STATUS.get(id) ?? IN_PROGRESS);
  const [errs, setErrs] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [view, setView] = useState<"readings" | "parts" | "time">("readings");
  const [parts, setParts] = useState([{ id: 1, p: "Air filter (standard)", c: "AF-STD-2.5 · replaces Filter (Attention)", src: "Van stock", q: 1, lot: "lot 2609A" }, { id: 2, p: "Drain pan tablet", c: "DP-TAB-10", src: "Van stock", q: 2, lot: "—" }]);
  const [partModal, setPartModal] = useState(false);
  const [signModal, setSignModal] = useState(false);
  const [signed, setSigned] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState(false);
  if (id === "job-internal-a") return <Page className="max-w-xl"><Card title="This page isn’t available" sub="Not assigned to you (NOT_FOUND)." /></Page>;
  const isReadOnly = ["Submitted", "Assigned", "On hold"].includes(status);
  const all = Object.values(groups).flat();
  const done = all.filter((k) => lookup(res, k)).length;
  const left = (g: string) => (lookup(groups, g) ?? []).filter((k) => !lookup(res, k)).length;
  const submit = () => {
    const e: string[] = [];
    const nul = all.length - done;
    if (nul) e.push(`${String(nul)} items still null — each needs a result, or not_inspected / not_applicable with a reason.`);
    if (work.trim().length < 10) e.push("Work performed must be 10–4000 characters.");
    for (const [k, v] of Object.entries(res)) { if ((v === NOT_INSPECTED || v === NOT_APPLICABLE) && !lookup(why, k)?.trim()) e.push(`${k}: reason required.`); }
    setErrs(e);
    if (e.length === 0) setConfirm(true);
  };
  // the add button of the readings and parts tabs
  const viewAction = () => {
    if (view === "readings") return <Btn size="sm" disabled={isReadOnly} onClick={() => { setReadings((r) => [...r, ["New reading", "", "", ""]]); }}><Icon name="add" /> Add reading</Btn>;
    if (view === "parts") return <Btn size="sm" disabled={isReadOnly} onClick={() => { setPartModal(true); }}><Icon name="add" /> Add part</Btn>;
    return null;
  };
  return (
    <Page>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground"><Link href="/technician" className="font-semibold text-primary"><Icon name="arrowLeft" /> Overview</Link><b className="text-ink">{id} · Bedroom AC</b><Badge tone={STATUS_TONE.get(status) ?? "warn"}>{status}</Badge></div>
      {status === "Assigned" && <Banner action={<span className="flex gap-2"><Btn size="sm" disabled>Start job</Btn><Btn size="sm" variant="ghost" onClick={() => { setCheckIn(true); }}>Preview check-in</Btn></span>}>Read-only until the window opens at 14:00 — Start is disabled before then. On site, Start job opens Check in (location + unit QR).</Banner>}
      {status === "Submitted" && <Banner tone="ok">Submitted v1 — read-only, awaiting quality review.</Banner>}
      {status === IN_PROGRESS && <Banner tone="warn">Work window ends in 15 min — unsaved input will be discarded at 12:00.</Banner>}
      {status === "On hold" && <Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={() => { setStatus(IN_PROGRESS); }}>Demo: HQ resumes</Btn>}>On hold by HQ — saving and submitting are blocked. Your draft v2 is kept; continue when HQ resumes the job.</Banner>}
      {status === IN_PROGRESS && <p className="text-right text-[11px] text-muted-foreground"><Plain className="underline" onClick={() => { setStatus("On hold"); }}>Demo: HQ puts the job on hold</Plain></p>}
      {errs.length > 0 && <Banner tone="crit"><b>Can’t submit:</b><ul className="list-disc pl-5 text-xs">{errs.slice(0, 5).map((e) => <li key={e}>{e}</li>)}</ul></Banner>}
      <div className="split">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Inspection checklist" action={<Tabs value={tab} onChange={selectTab} tabs={groupTabs} />}>
            <ul className="divide-y divide-line">
              {(lookup(groups, tab) ?? []).map((k) => (
                <li key={k} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[13px] font-semibold">{k}</span>
                    <div className="flex flex-wrap gap-1">{([["normal", "Normal"], ["attention", "Attention"], [NOT_INSPECTED, "Not inspected"], [NOT_APPLICABLE, "N/A"]] as const).map(([v, l]) => <Plain key={v} disabled={isReadOnly} onClick={() => { setRes((r) => ({ ...r, [k]: v })); }} aria-pressed={lookup(res, k) === v} className={cx("rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-60", lookup(res, k) === v ? (CHOSEN.get(v) ?? "border-primary bg-primary-soft text-primary") : "border-line hover:bg-surface2")}>{l}</Plain>)}</div></div>
                  {(lookup(res, k) === "attention" || lookup(res, k) === NOT_INSPECTED || lookup(res, k) === NOT_APPLICABLE) && <div className="mt-1.5"><Input disabled={isReadOnly} placeholder="Reason…" value={lookup(why, k) ?? ""} onChange={(e) => { setWhy((w) => ({ ...w, [k]: e.target.value })); }} /></div>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-muted-foreground">Initial result is always null — normal is never preselected. Not inspected/not applicable require a reason.</p>
          </Card>
          <Card title={<Tabs value={view} onChange={setView} tabs={[{ id: "readings", label: "Readings", count: readings.length }, { id: "parts", label: "Parts & refrigerant", count: parts.length }, { id: "time", label: "Time on site" }]} />} action={viewAction()}>
            {view === "parts" ? <PartsView parts={parts} readOnly={isReadOnly} onRemove={(i) => { setParts((p) => p.filter((_, k) => k !== i)); }} /> : null}{view !== "parts" && view === "time" && <TimeView />}{view !== "parts" && view !== "time" && <div className="scroll-x"><table className="w-full min-w-[460px] text-[13px]"><thead className="text-left text-[11px] uppercase text-muted-foreground"><tr><th>Metric</th><th>Value</th><th>Unit</th><th>Linked item</th></tr></thead><tbody>{readings.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="py-1.5 pr-2"><Input disabled={isReadOnly} value={c} onChange={(e) => { setCell(i, j, e.target.value); }} /></td>)}</tr>)}</tbody></table></div>}
          </Card>
          <Card title="Work report — draft v2">
            <Field label="Work performed & next action (10–4000 characters)"><Textarea disabled={isReadOnly} value={work} onChange={(e) => { setWork(e.target.value); }} className="min-h-[110px]" /></Field>
            <p className="mt-3 text-[13px] font-semibold">Replacement parts: {parts.length} lines · R32 +0.25 kg <Plain className="text-xs text-primary" onClick={() => { setView("parts"); }}>(see Parts & refrigerant)</Plain></p>
            <div className="grid-fluid mt-2" style={{ ["--min"as string]: "150px" }}><Field label="Next action"><Select disabled={isReadOnly}><option>None</option><option>Re-inspect</option><option>Replace part</option></Select></Field></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface2 p-3"><div><b className="text-[13px]">Customer sign-off</b><div>{signed ? <Badge tone="ok">Signed · {signed}</Badge> : <Badge tone="warn">Not signed</Badge>}</div></div><Btn size="sm" disabled={isReadOnly} onClick={() => { setSignModal(true); }}>{signed ? "Sign again" : "Get signature"}</Btn></div>
            <div className="mt-3 rounded-xl border border-dashed border-line p-4 text-center text-xs text-muted-foreground">Photos (JPEG/PNG, ≤5 MiB, ≤10) · 1 attached · <Plain disabled={isReadOnly} className="font-semibold text-primary disabled:opacity-50" onClick={() => { toast("Photo added (demo)"); }}><Icon name="add" /> Add photo</Plain></div>
            <p className="mt-2 text-[11px] text-muted-foreground">Submitted versions become read-only. A report returned for rework continues as a new draft version.</p>
            {!isReadOnly && <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn onClick={() => { toast("Draft autosaved 11:44"); }}>Save draft</Btn><Btn variant="primary" onClick={submit}>Submit report</Btn></div>}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Checklist progress"><div className="mb-2 flex justify-between text-xs"><b>{done} / {all.length}</b><span className="text-muted-foreground">{all.length - done} items still null</span></div><UtilizationBar pct={(done / all.length) * 100} label={`Checklist progress: ${String(done)} / ${String(all.length)}`} />{Object.keys(groups).map((g) => <div key={g} className="mt-2 flex justify-between text-xs"><span className="capitalize">{g}</span><span>{(lookup(groups, g) ?? []).length - left(g)} / {(lookup(groups, g) ?? []).length}</span></div>)}</Card>
          <Card title="Job & unit" action={<Link className="text-xs font-semibold text-primary" href="/technician/units/unit-online-rto">Unit <Icon name="arrowRight" /></Link>}><SummaryList items={[["Window", "10:00–12:00 today"], ["Site", "customer-a · Home A › 1F › Bedroom"], ["Access", "Security desk · show job ID"], ["Unit", "unit-online-rto · Split 2.5 kW"], ["Linked alert", "Bedroom too hot · warning"]]} /><div className="mt-3 flex flex-wrap gap-2"><Link className="text-xs font-semibold text-primary" href="/technician/units/unit-online-rto/alerts?jobId=job-t07">Alert evidence <Icon name="arrowRight" /></Link><Link className="text-xs font-semibold text-primary" href="/technician/units/unit-online-rto/control?jobId=job-contractor-a">Diagnostics <Icon name="arrowRight" /></Link></div></Card>
          <Card title="Versions & autosave"><SummaryList items={[["Draft v2", "autosaved 11:44 · 7 results · 1 photo"], ["Draft v1", "saved 10:40 · 3 results · no photos"], ["Work window", "10:00–12:00 · warning at 11:45 · discard at 12:00"]]} /></Card>
        </div>
      </div>
      <Modal open={confirm} onClose={() => { setConfirm(false); }} title="Submit report v2?" footer={<><Btn onClick={() => { setConfirm(false); }}>Cancel</Btn><Btn variant="primary" onClick={() => { setStatus("Submitted"); setConfirm(false); toast("Report v2 submitted"); }}>Submit</Btn></>}><p className="text-[13px]">Submitted versions become read-only. HQ/contractor quality review follows.</p>{!signed && <Banner tone="warn">No customer sign-off yet — the report can still be submitted; HQ sees “not signed”.</Banner>}</Modal>
      <Modal open={partModal} onClose={() => { setPartModal(false); }} title="Add part" footer={<><Btn onClick={() => { setPartModal(false); }}>Cancel</Btn><Btn variant="primary" onClick={() => { setParts((p) => [...p, { id: Math.max(0, ...p.map((x) => x.id)) + 1, p: "Capacitor 35 µF", c: "CAP-35", src: "Van stock", q: 1, lot: "lot 2608C" }]); setPartModal(false); toast("Part added — van stock is deducted when the report is accepted"); }}>Add</Btn></>}>
        <Field label="Part (van stock)"><MockSearchSelect label="Part (van stock)" options={["Capacitor 35 µF · CAP-35 · 3 in van", "Air filter (standard) · AF-STD-2.5 · 1 in van"]} /></Field>
        <div className="grid-fluid" style={{ ["--min" as string]: "140px" }}><Field label="Qty"><Input type="number" defaultValue={1} /></Field><Field label="Lot / serial"><Input defaultValue="lot 2608C" /></Field></div>
        <Field label="Replaces checklist item (optional)"><Select><option>—</option><option>Filter (Attention)</option></Select></Field>
      </Modal>
      <Modal open={signModal} onClose={() => { setSignModal(false); }} title="Customer sign-off" footer={<><Btn onClick={() => { setSignModal(false); }}>Cancel</Btn><Btn variant="primary" onClick={() => { setSigned("Ms Tan · 11:52"); setSignModal(false); toast("Signature saved for report v2"); }}>Save signature</Btn></>}>
        <SummaryList items={[["Report", "draft v2 · 7 / 18 results"], ["Parts", `${String(parts.length)} lines`], ["Time on site", "10:05 – now"]]} />
        <Field label="Signer name"><Input defaultValue="Ms Tan" /></Field>
        <div className="grid h-32 place-items-center rounded-xl border border-dashed border-line text-xs text-muted-foreground"><span className="flex items-center gap-1"><Icon name="signature" />Sign here</span></div>
        <p className="text-[11px] text-muted-foreground">The signature is bound to this report version; saving the draft again clears it.</p>
      </Modal>
      <Modal open={checkIn} onClose={() => { setCheckIn(false); }} title="Check in at site" footer={<><Btn onClick={() => { setCheckIn(false); }}>Cancel</Btn><Btn variant="primary" onClick={() => { setCheckIn(false); toast("Checked in — job started (demo)"); }}>Check in & start</Btn></>}>
        <p className="text-xs text-muted-foreground">{id} · Bedroom AC · Now 14:02</p>
        <SummaryList items={[["Location", <Badge key="l" tone="ok" icon="check">78 m from site (within 200 m)</Badge>], ["Unit QR", <Badge key="q" tone="ok" icon="check">unit-online-rto matched</Badge>], ["Arrival", <Badge key="a" tone="ok" icon="check">inside work window</Badge>]]} />
        <Banner>If location is unavailable or the QR code is missing, check in manually with a reason.</Banner>
      </Modal>
    </Page>
  );
}

function PartsView({ parts, readOnly, onRemove }: Readonly<{ parts: { id: number; p: string; c: string; src: string; q: number; lot: string }[]; readOnly: boolean; onRemove: (i: number) => void }>) {
  return (
    <div className="flex flex-col gap-3">
      <DataTable rowKey={(r) => String(r.id)} rows={parts} cols={[{ key: "p", label: "Part", render: (r) => <div><b>{r.p}</b><div className="text-[11px] text-muted-foreground">{r.c}</div></div> }, { key: "s", label: "Source", render: (r) => r.src }, { key: "q", label: "Qty", render: (r) => r.q }, { key: "l", label: "Lot / serial", render: (r) => r.lot }, { key: "x", label: "", render: (r) => <Plain disabled={readOnly} className="text-xs font-semibold text-primary" onClick={() => { onRemove(parts.indexOf(r)); }}>Remove</Plain> }]} />
      <b className="text-[13px]">Refrigerant (R32) — cylinder CYL-R32-0182</b>
      <div className="grid-fluid" style={{ ["--min" as string]: "120px" }}>{[["Recovered", "0.40 kg"], ["Charged", "0.65 kg"], ["Net added", "+0.25 kg"], ["Leak check", "Pass · electronic detector"]].map(([k, v]) => <div key={k} className="rounded-xl bg-surface2 p-3"><div className="text-[11px] text-muted-foreground">{k}</div><div className="font-bold">{v}</div></div>)}</div>
      <p className="text-[11px] text-muted-foreground">Stock is deducted from your van when the report is accepted. Refrigerant amounts are kept per unit for leak-check logs.</p>
    </div>
  );
}
function TimeView() {
  return (
    <div>
      <SummaryList items={[["Arrived", <Badge key="a" tone="ok">10:05 · checked in</Badge>], ["Location", "78 m from site · QR matched"], ["Started", "10:12"], ["Paused", "—"], ["Finished", "— (on submit)"], ["On-site time", "1 h 33 min"]]} />
      <p className="mt-2 text-[11px] text-muted-foreground">Arrival inside the agreed window counts toward SLA. Times are part of the report and visible to the contractor and HQ.</p>
    </div>
  );
}
