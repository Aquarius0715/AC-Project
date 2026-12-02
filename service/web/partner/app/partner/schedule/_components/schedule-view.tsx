"use client";
const TEXT_MUTED_FOREGROUND = "text-muted-foreground";
const TEXT_PRIMARY = "text-primary";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Badge, Banner, Btn, Card, EmptyState, Field, ListRow, Page, Select, Textarea, cx, Plain, ScrollX } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { zonedInstant } from "@ac/web/lib/i18n";
import { assignRefusal, sameInstant, weekGrid, type WeekCell } from "@ac/web/lib/partnerSchedule";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import { assignTechnician } from "../actions";
import type { ScheduleLive } from "../_lib/load";
import { Icon } from "@ac/web/components/Icon";
import { DateTimeSelect } from "@ac/web/components/TimeSelect";

const toneText: Record<string, string> = { crit: "text-crit", warn: "text-warn", muted: TEXT_MUTED_FOREGROUND, primary: TEXT_PRIMARY, ok: "text-ok" };
const barTone: Record<string, string> = { crit: "bg-crit", warn: "bg-warn", primary: "bg-primary", muted: "bg-muted-foreground", ok: "bg-ok" };
const cellTone: Record<WeekCell["kind"], string> = {
  booked: "bg-primary text-white", free: "border border-dashed border-line text-muted-foreground", leave: "bg-warn-soft text-warn", none: "bg-surface2 text-muted-foreground", proposal: "border-2 border-dashed border-primary bg-primary-soft/60 text-primary",
};

/** The contractor's schedule & assignments (FR-P03, Figma Contractor 03-1…03-10) from the Core API. Texts in the user's
display language; the job's times come formatted from the loader, the team's week is in Kuala Lumpur time (IR275). */
export function ScheduleView({ live }: Readonly<{ live: ScheduleLive }>) {
  const t = useT();
  const patch = useUrlPatch();
  if (live.rows.length === 0) {
    return (
      <Page>
        <EmptyState title={t("No accepted jobs")} action={<Link className="text-sm font-semibold text-primary" href="/partner/jobs?tab=offered">{t("link::Open offers")} <Icon name="arrowRight" /></Link>}>
          {t("Jobs your company has accepted appear here to assign a technician for the agreed visit time.")}
        </EmptyState>
      </Page>
    );
  }
  const sel = live.selected;
  return (
    <Page>
      <div className="split-rev">
        <div className="flex min-w-0 flex-col gap-4 self-start">
          <Card title={t("Accepted jobs")} action={
            <label className="flex items-center gap-1 text-[11px] text-muted-foreground">{t("Sort")}
              <Select aria-label={t("Sort")} className="w-auto py-1 text-[11px]" value={live.sort} onChange={(e) => { patch({ sort: e.target.value === "status" ? null : e.target.value }); }}>
                {live.sorts.map((s) => <option key={s.id} value={s.id}>{s.text}</option>)}
              </Select>
            </label>
          }>
            <div className="flex flex-col gap-2">
              {live.rows.map((r) => (
                <ListRow key={r.id} selected={sel?.id === r.id} href={`/partner/schedule?jobId=${r.id}${live.sort === "status" ? "" : `&sort=${live.sort}`}`}>
                  <div className="min-w-0">
                    <b className={cx("block truncate text-[13px]", sel?.id === r.id && TEXT_PRIMARY)}>{r.short} · {r.title}</b>
                    <span className={cx("block text-xs", r.tone ? toneText[r.tone] : TEXT_MUTED_FOREGROUND)}>{r.line}</span>
                  </div>
                </ListRow>
              ))}
            </div>
          </Card>
          <Card title={t("Delegation windows")} sub={t("Work must fit inside each window. Access ends automatically at the end time.")}>
            {live.rows.map((r) => (
              <div key={r.id} className="border-t border-line py-2 first:border-0">
                <div className="flex items-center justify-between gap-2 text-xs"><b>{r.short}</b><span className={cx("font-semibold", toneText[r.leftTone])}>{r.left}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface2"><div className={cx("h-full rounded-full", barTone[r.leftTone])} style={{ width: `${String(r.ended ? 100 : r.elapsedPct)}%` }} /></div>
                <div className="mt-1 text-[11px] text-muted-foreground">{r.windowText}</div>
              </div>
            ))}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {sel ? <Workspace key={sel.id} sel={sel} week={live.week} members={live.members} zone={live.zone} otherZone={live.otherZone} /> : <Card title={t("Assign")}><p className="text-[13px] text-muted-foreground">{t("The job is no longer delegated to your company — pick another one.")}</p></Card>}
        </div>
      </div>
    </Page>
  );
}

type Selected = NonNullable<ScheduleLive["selected"]>;
interface Choice { tech: string; setTech: (v: string) => void; end: string; setEnd: (v: string) => void }

/** The form and the week of the selected job share the chosen technician and end (the week's “This proposal”). */
function Workspace({ sel, week, members, zone, otherZone }: Readonly<{ sel: Selected; week: ScheduleLive["week"]; members: ScheduleLive["members"]; zone: string; otherZone: boolean }>) {
  const firstEligible = sel.candidates.find((c) => c.eligible && c.id !== sel.currentId) ?? sel.candidates.find((c) => c.eligible);
  const [tech, setTech] = useState(firstEligible?.id ?? "");
  const [end, setEnd] = useState(sel.text.end);
  const choice = { tech, setTech, end, setEnd };
  return (
    <>
      <AssignCard sel={sel} choice={choice} zone={zone} otherZone={otherZone} />
      {week && <WeekCard week={week} members={members} sel={sel} choice={choice} zone={zone} />}
    </>
  );
}

/** The slot the form proposes: the agreed or current one, or the same start with the chosen end — typed in the user's
display time zone (NFR-08) — while extending. */
function proposedSlot(mode: Exclude<Selected["mode"], { kind: "blocked" }>, end: string, zone: string) {
  const endAt = mode.kind === "extend" && end ? zonedInstant(end.slice(0, 10), end.slice(11, 16), zone) : "";
  return mode.kind === "extend" && endAt ? { startAt: mode.slot.startAt, endAt } : mode.slot;
}
// a blocked selection has no slot to change
const proposed = (sel: Selected, end: string, zone: string) => (sel.mode.kind === "blocked" ? sel.mode.slot : proposedSlot(sel.mode, end, zone));

function AssignCard({ sel, choice, zone, otherZone }: Readonly<{ sel: Selected; choice: Choice; zone: string; otherZone: boolean }>) {
  const t = useT();
  const m = sel.mode;
  const [pending, run] = useAction();
  const { tech, setTech, end, setEnd } = choice;
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "crit" | "warn"; text: string } | null>(null);
  const patch = useUrlPatch();
  const chosen = sel.candidates.find((c) => c.id === tech);
  const currentName = sel.candidates.find((c) => c.id === sel.currentId)?.name;
  const window = sel.text.window ? t("Delegation period: {span} — work must fit within this window.", { span: sel.text.window }) : null;
  if (m.kind === "blocked") {
    return (
      <Card title={m.title}>
        <div className="flex flex-col gap-3">
          <Banner tone={m.banner.tone === "muted" ? undefined : m.banner.tone}>{m.banner.text}</Banner>
          {window && <Banner>{window}</Banner>}
          <div className="flex flex-wrap gap-2"><Link className="text-xs font-semibold text-primary" href={`/partner/jobs/${sel.id}`}>{t("Open the job")} <Icon name="arrowRight" /></Link><Link className="text-xs font-semibold text-primary" href={`/partner/history?jobId=${sel.id}`}>{t("Job history")} <Icon name="arrowRight" /></Link></div>
        </div>
      </Card>
    );
  }
  const slot = proposedSlot(m, end, zone);
  const endOk = !m.endEditable || (!!end && Date.parse(slot.endAt) >= Date.parse(m.slot.endAt));
  const isReasonMissing = m.reasonRequired && !reason.trim();
  const isSame = tech === sel.currentId && !sel.moved && (!m.endEditable || sameInstant(slot.endAt, m.slot.endAt));
  const sameWhy = m.kind === "reassign" ? "Choose another technician or another time" : "Choose another technician or a later end";
  const sameError = tried && isSame ? t(sameWhy) : undefined;
  const save = () => {
    setTried(true);
    if (!tech || isReasonMissing || !endOk || isSame) return;
    const name = chosen?.name ?? t("technician");
    run(() => assignTechnician(sel.id, sel.version, tech, slot, reason), t(m.kind === "assign" ? "Technician assigned — waiting for acceptance" : "Assignment changed"),
      (v) => { setResult({ tone: "ok", text: t(m.kind === "assign" ? "Assigned {name} for {slot}. The technician must accept the assignment; HQ and the technician are notified." : "Changed to {name} for {slot}. The technician must accept the assignment; HQ and the technician are notified.", { name, slot: v.slot }) }); },
      (f: ActionFailure) => { setResult({ tone: f.code === "CONFLICT" ? "warn" : "crit", text: assignRefusal(f, name, t) }); });
  };
  let visitField: ReactNode;
  if (m.endEditable) visitField = (
          <div className="grid-fluid" style={{ ["--min" as string]: "220px" }}>
            <Field label={t("Work start (kept)")}><div className="rounded-control border border-line bg-surface2 px-3 py-2 text-[13px] font-semibold"><Icon name="locked" /> {sel.text.start}</div></Field>
            <Field label={t("Work end (same or later)")} hint={t("Times in {zone}.", { zone })} error={tried && !endOk ? t("The end must be at or after the current end") : undefined}><DateTimeSelect value={end} min={sel.text.end} onChange={(v) => { setEnd(v); }} /></Field>
          </div>
  );
  else if (sel.times.length > 1) visitField = (
          <Field label={t("Visit time · pick one of the times the client agreed")} hint={t("Only these times are agreed; a different time needs the client’s approval via HQ.")}>
            <div role="radiogroup" aria-label={t("Visit time")} className="flex flex-col gap-1.5">
              {sel.times.map((x, k) => (
                <Plain key={x.text} type="button" role="radio" aria-checked={x.on} onClick={() => { patch({ slot: String(k) }); }}
                  className={cx("rounded-xl border px-3 py-2 text-left text-[13px] font-semibold", x.on ? "border-primary bg-primary-soft/60 text-primary" : "border-line bg-surface")}>{x.text}</Plain>
              ))}
            </div>
          </Field>
  );
  else visitField = (
          <Field label={t("Visit time (agreed with the client)")} hint={t("Fixed. A different time needs the client’s approval via HQ.")}>
            <div className="rounded-control border border-line bg-surface2 px-3 py-2 text-[13px] font-semibold"><Icon name="locked" /> {sel.text.slot}</div>
          </Field>
  );
  return (
    <Card title={m.title}>
      <div className="flex flex-col gap-3">
        {m.banner && <Banner tone={m.banner.tone === "muted" ? undefined : m.banner.tone}>{m.banner.text}</Banner>}
        {window && <Banner>{window}</Banner>}
        {sel.text.request && <p className="text-[13px]"><span className="text-muted-foreground">{t("Request")}: </span>“{sel.text.request}”</p>}
        <Field label={sel.currentId ? t("New technician (current: {name})", { name: currentName ?? "—" }) : t("Technician (own company, active, qualified)")} error={tried && !tech ? t("Choose a technician") : sameError}>
          <div role="radiogroup" aria-label={t("Technician")} className="flex flex-col gap-1.5">
            {sel.candidates.length === 0 && <p className="text-[13px] text-muted-foreground">{t("No technicians in your company yet — add them in Team & capacity.")}</p>}
            {sel.candidates.map((c) => (
              <Plain key={c.id} type="button" role="radio" aria-checked={tech === c.id} disabled={!c.eligible} onClick={() => { setTech(c.id); }}
                className={cx("flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left", tech === c.id ? "border-primary bg-primary-soft/60" : "border-line bg-surface", !c.eligible && "cursor-not-allowed opacity-70")}>
                {/* the name keeps at least 10rem; a long reason (the missing qualifications) goes below it and wraps */}
                <span className="min-w-0 flex-[1_1_10rem]"><b className={cx("block text-[13px]", tech === c.id && TEXT_PRIMARY)}>{c.name}</b><span className="block text-[11px] text-muted-foreground">{c.sub}</span></span>
                <Badge tone={c.badge.tone} className="h-auto min-h-5 max-w-full whitespace-normal text-left">{c.badge.text}</Badge>
              </Plain>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("Only active technicians of your company are listed; eligibility is checked again on save.")}
            {otherZone && ` ${t("Free hours are in Kuala Lumpur time (Asia/Kuala_Lumpur).")}`}
          </p>
        </Field>
        {visitField}
        {m.kind !== "assign" && (
          <Field label={t(m.reasonRequired ? "Reason for reassignment (required, 1–1000)" : "Reason (optional, kept with the change)")} error={tried && isReasonMissing ? t("A reason is required while the work is under way") : undefined}>
            <Textarea value={reason} maxLength={1000} onChange={(e) => { setReason(e.target.value); }} placeholder={m.reasonRequired ? t("tech-external-a is on sick leave from today.") : ""} />
          </Field>
        )}
        {m.kind === "extend" && chosen && chosen.id !== sel.currentId && <Banner tone="warn">{t("On save, {current} loses action access immediately. The job keeps its state; {name} continues in a new draft version and the original report authorship is kept.", { current: currentName ?? t("the current technician"), name: chosen.name })}</Banner>}
        {sel.ack && m.kind === "reassign" && sel.ack.status !== "cant_make" && <Banner tone={sel.ack.status === "accepted" ? "ok" : "primary"}>{t(sel.ack.status === "accepted" ? "The current technician accepted the assignment" : "Waiting for the current technician to accept the assignment.")}</Banner>}
        {sel.text.alternative && <p className="text-[11px] text-muted-foreground">{t("The technician could do {slot} instead — a different time needs the client’s approval via HQ.", { slot: sel.text.alternative })}</p>}
        {sel.candidates.length > 0 && sel.candidates.every((c) => !c.eligible) && <Banner tone="warn">{t("No technician of your company can take this time (busy, unavailable or not qualified). Free a technician in Team & capacity, or ask HQ to agree another time with the client.")}</Banner>}
        {chosen && (chosen.eligible
          ? <Banner tone="ok">{t("No overlapping confirmed schedule for {name} in this window.", { name: chosen.name })}</Banner>
          : <Banner tone="warn">{t("{name}: {reason} — saving is refused.", { name: chosen.name, reason: chosen.badge.text })}</Banner>)}
        {result && <Banner tone={result.tone}>{result.text}</Banner>}
        <Btn variant="primary" className="w-full justify-center" disabled={pending || sel.candidates.every((c) => !c.eligible)} onClick={save}>{m.kind === "extend" && tech === sel.currentId ? t("Save new slot") : m.button}</Btn>
        <p className="text-[11px] text-muted-foreground">{t("Reassigning a job already in progress requires a reason and immediately revokes the previous technician’s access.")}</p>
      </div>
    </Card>
  );
}

function WeekCard({ week, members, sel, choice, zone }: Readonly<{ week: NonNullable<ScheduleLive["week"]>; members: ScheduleLive["members"]; sel: Selected; choice: Choice; zone: string }>) {
  const t = useT();
  const slot = proposed(sel, choice.end, zone);
  // the current booking, not a proposal; another agreed time with the same technician is one (IR636)
  const isUnchanged = choice.tech === sel.currentId && !sel.moved && !!slot && !!sel.mode.slot && sameInstant(slot.endAt, sel.mode.slot.endAt);
  const proposal = slot && sel.mode.kind !== "blocked" && choice.tech && !isUnchanged ? { technicianId: choice.tech, short: sel.short, slot } : null;
  const rows = weekGrid(week.dates, members, week.capacity, new Map(Object.entries(week.jobsOf)), proposal, t);
  return (
    <Card title={week.title} action={<Link href="/partner/team" className="text-xs font-semibold text-primary">{t("Team & capacity")} <Icon name="arrowRight" /></Link>}>
      {rows.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No technicians in your company yet.")}</p> : (
        <ScrollX>
          <table className="w-full min-w-[720px] text-[11px]">
            <thead><tr><td className="p-1 text-left" />{week.dates.map((d, k) => <th key={d} className={cx("p-1 text-center font-semibold", d === week.today ? TEXT_PRIMARY : TEXT_MUTED_FOREGROUND)}>{week.days[k]}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-1.5 align-top"><b className="text-xs">{r.name}</b><div className="text-muted-foreground">{r.sub}</div></td>
                  {r.cells.map((c, k) => <td key={k} className="p-1"><div className={cx("min-h-9 rounded-lg px-1.5 py-1", cellTone[c.kind])}><b className="block">{c.text}</b>{c.sub && <span className="block truncate">{c.sub}</span>}</div></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
      <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary" />{t("Confirmed assignment")}</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm border border-dashed border-primary" />{t("This proposal")}</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-warn-soft" />{t("Leave / unavailable")}</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-surface2" />{t("No available hours")}</span>
      </p>
      <p className="text-[11px] text-muted-foreground">{t("Only own-company technicians are shown. Days and times in Kuala Lumpur time (Asia/Kuala_Lumpur). A time that overlaps a confirmed block is refused on save.")}</p>
    </Card>
  );
}
