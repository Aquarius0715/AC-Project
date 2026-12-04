"use client";
const TEMPERATURE_LIMIT = "temperature_limit";

import { anySet } from "@ac/web/lib/filters";
import Link from "next/link";
import { useState } from "react";
import { Badge, Banner, Btn, Card, Check, DataTable, EmptyState, Field, Input, ListRow, Modal, Page, Select, Steps, SummaryList, Textarea, Plain } from "@ac/web/components/ui";
import { useI18n, useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { amount } from "@ac/web/lib/energy";
import { zonedInstant, zonedParts } from "@ac/web/lib/i18n";
import {
  lifecycleStates, policyText, states, stateTone, stateWord,
  type ApiRestriction, type Policy, type RestrictionRow, type RestrictionState, type UnitRow,
} from "@ac/web/lib/restrictions";
import { executeRestriction, reconcileUnits, requestRelease, retryUnits, scheduleRestriction } from "../actions";
import { Icon } from "@ac/web/components/Icon";
import { NeedsAccess } from "@ac/web/components/NeedsAccess";
import { oneOf } from "@ac/web/lib/oneOf";
import type { RestrictionRecoveryCase } from "@ac/web/lib/contracts.gen";
import { commonRange, sharesNoSetpoint } from "@ac/web/lib/temperatureRange";
import { codePoints } from "@ac/web/lib/text";
import { DateTimeSelect } from "@ac/web/components/TimeSelect";

interface ScheduleContract {
  id: string; version: number; label: string; rulesVersion: string; recipients: number; invoices: { id: string; number: string }[];
  units: { id: string; name: string; blocked: string | null; temperature: { min: number; max: number; step: number } | null }[];
}
export type RestrictionsLive = {
  now: string; full: boolean; canWrite: boolean; canUnits: boolean; scope: { contractId?: string; invoiceId?: string; status?: RestrictionState };
  rows: RestrictionRow[]; counts: Record<RestrictionState, number>; contracts: { id: string; label: string }[];
  /** the invoices that restrictions cite as a cause, for the Cause invoice filter */
  causes: { id: string; label: string }[];
  selected?: {
    r: ApiRestriction; contract: string; causes: { id: string; number: string; paid: boolean; processing: boolean; amountMinor: number | null; currency: string }[]; allPaid: boolean; units: UnitRow[];
    /** formatted on the server in the display language and time zone (IR282) */
    texts: { notice: string; executeAfter: string; period: string | null; intent: string; execute: string | null; release: string | null };
  };
  schedule?: ScheduleContract[];
} | null;

/** The restriction manager (FR-A09) in API mode: scope, state and selection live in the URL; schedule, execute,
release requests, retries and reconciliation are Server Actions with the restriction version. Texts in the display
language; HQ types the execution time in the display time zone (IR301). */
/** The word of a cause invoice's payment state: paid, a payment under way (IR773), or unpaid. */
function causeStatus(c: { paid: boolean; processing: boolean }): "paid" | "processing" | "unpaid" {
  if (c.paid) return "paid";
  return c.processing ? "processing" : "unpaid";
}

export function RestrictionsView({ live }: { live: RestrictionsLive }) {
  return live ? <Manager live={live} /> : <NeedsAccess what="Restrictions" permission="restriction.read" />;
}

function Manager({ live }: Readonly<{ live: NonNullable<RestrictionsLive> }>) {
  const t = useT();
  const nav = useUrlPatch();
  const [pending, run] = useAction();
  const now = new Date(live.now);
  const sel = live.selected;
  const r = sel?.r;
  const [confirmRules, setConfirmRules] = useState(false);
  const [retry, setRetry] = useState<null | { phase: "apply" | "release"; unitIds: string[]; reason: string }>(null);
  const [scheduling, setScheduling] = useState(false);
  const stepOf = () => {
    if (!r) return 0;
    return r.state === "cancelled" ? -1 : lifecycleStates.indexOf(r.state);
  };
  const step = stepOf();
  const exec = sel?.texts.execute ?? null;
  const release = sel?.texts.release ?? null;
  const recovery: Record<RestrictionRecoveryCase["state"], string> = { pending: t("pending"), removing: t("removing"), resolved: t("resolved") };
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">{states.map((s) => <Plain key={s} onClick={() => { nav({ status: live.scope.status === s ? null : s, restrictionId: null }); }} aria-pressed={live.scope.status === s} className={`rounded-full px-2.5 py-1 text-xs ${live.scope.status === s ? "bg-primary-soft text-primary" : "bg-surface2"}`}><span className="text-muted-foreground">{stateWord(s, t)}</span> <b>{live.counts[s]}</b></Plain>)}</div>
        {live.canWrite && <Btn size="sm" variant="primary" onClick={() => { setScheduling(true); }}><Icon name="add" /> {t("Schedule restriction")}</Btn>}
      </div>
      {live.full && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("Contract")}><Select value={live.scope.contractId ?? ""} onChange={(e) => { nav({ contractId: e.target.value || null, restrictionId: null }); }}><option value="">{t("All contracts")}</option>{live.contracts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
          <Field label={t("Cause invoice")}><Select value={live.scope.invoiceId ?? ""} onChange={(e) => { nav({ invoiceId: e.target.value || null, restrictionId: null }); }}>
            <option value="">{t("All cause invoices")}</option>
            {live.causes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            {live.scope.invoiceId && live.causes.every((c) => c.id !== live.scope.invoiceId) && <option value={live.scope.invoiceId}>{t("invoice {id} — no restriction cites it", { id: live.scope.invoiceId.slice(0, 8) })}</option>}
          </Select></Field>
        </div>
      )}
      {!live.full && <Banner>{t("Release view (“Override restrictions” only): billing fields are not shown.")}</Banner>}
      <div className="split-rev">
        <Card title={t("Restrictions")} sub={t("newest first")} className="self-start">
          {live.rows.length === 0 ? <EmptyState title={t("No restrictions")}>{t(anySet(live.scope.contractId, live.scope.invoiceId, live.scope.status) ? "No restriction matches this scope." : "No restriction has been applied yet.")}</EmptyState> : <div className="flex flex-col gap-2">{live.rows.map((x) => <ListRow key={x.id} selected={r?.id === x.id} onClick={() => { setConfirmRules(false); nav({ restrictionId: x.id }); }}><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><b className="truncate text-[13px]">{x.id.slice(0, 8)}</b><Badge tone={stateTone(x.state)}>{stateWord(x.state, t)}</Badge></div><div className="text-[11px] text-muted-foreground">{x.label}</div><div className="text-[11px] text-muted-foreground">{x.policy} · {t(x.units === 1 ? "1 unit" : "{n} units", { n: x.units })} · {x.progress}</div></div></ListRow>)}</div>}
        </Card>
        {r ? (
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t("Restriction {id}", { id: r.id.slice(0, 8) })} sub={t("{contract} · rules {rules} · version {v}", { contract: sel.contract, rules: r.rulesVersion, v: r.version })} action={<Link className="text-xs font-semibold text-primary" href={`/admin/restrictions/${r.id}`}>{t("Exception / override")} <Icon name="arrowRight" /></Link>}>
              {step >= 0 ? <Steps steps={lifecycleStates.map((s) => stateWord(s, t))} current={step} /> : <Banner tone="muted">{t("Cancelled — no further commands.")}</Banner>}
              <div className="mt-4"><SummaryList cols={2} items={[
                [t("Policy"), policyText(r.policy, t)], [t("Notice"), sel.texts.notice],
                [t("Execute after"), sel.texts.executeAfter], [t("Grace / exception"), sel.texts.period ?? t("none")],
                ...(live.full ? [[t("Reason shown to the customer"), r.reason ? `“${r.reason}”` : "—"] as [string, string]] : []),
                [t("Release intent"), sel.texts.intent],
              ]} /></div>
              {live.canWrite && (
                <div className="mt-3 flex flex-col gap-2">
                  {r.state === "scheduled" && <>
                    <Check label={t("I confirm the rules version {rules} still applies", { rules: r.rulesVersion })} checked={confirmRules} disabled={!!exec} onChange={setConfirmRules} />
                    <div className="flex flex-wrap items-center gap-2"><Btn variant="primary" disabled={pending || !!exec || !confirmRules} onClick={() => { run(() => executeRestriction(r.id, r.version, r.rulesVersion), t("Executed — apply requests sent per unit"), () => { setConfirmRules(false); }); }}>{t("Execute")}</Btn>{exec && <span className="text-xs text-muted-foreground">{exec}</span>}</div>
                  </>}
                  {(r.state === "requested" || r.state === "applied") && <div className="flex flex-wrap items-center gap-2"><Btn disabled={pending || !!release} onClick={() => { run(() => requestRelease(r.id, r.version), t("Release requested — remove commands sent per unit")); }}>{t("Request release")}</Btn>{release && <span className="text-xs text-muted-foreground">{release}</span>}</div>}
                </div>
              )}
            </Card>
            {live.full && (
              <Card title={t("Cause invoices")} action={<Link className="text-xs font-semibold text-primary" href="/admin/billing?overdueOnly=true">{t("Open in Billing")} <Icon name="arrowRight" /></Link>}>
                {sel.causes.map((c) => <p key={c.id} className="text-[13px]"><Link className="font-semibold text-primary" href={`/admin/billing?invoiceId=${c.id}`}>{c.number}</Link> · {c.amountMinor === null ? "—" : amount(c.amountMinor, c.currency)} <Badge tone={c.paid ? "ok" : "warn"}>{t(causeStatus(c))}</Badge></p>)}
                <p className="mt-1 text-xs text-muted-foreground">{t("{unpaid} of {total} cause invoices unpaid. When every cause invoice is paid, a scheduled restriction is cancelled and an applied one moves to “release requested”.", { unpaid: sel.causes.filter((c) => !c.paid).length, total: sel.causes.length })}</p>
              </Card>
            )}
            <Card title={t("Units")}>
              <DataTable rows={sel.units} rowKey={(u) => u.unitId} cols={[
                { key: "u", label: t("Unit"), render: (u) => <b>{u.name}</b> }, { key: "a", label: t("restriction::Apply"), render: (u) => u.apply }, { key: "r", label: t("Release"), render: (u) => u.release },
                { key: "o", label: t("Observed"), render: (u) => <span className="text-xs">{u.observed}{u.pending ? ` · ${t("pending: {reason}", { reason: u.pending })}` : ""}</span>, hideBelow: "sm" },
                { key: "c", label: t("Commands"), render: (u) => <span className="text-xs">{u.commands}</span>, hideBelow: "md" },
                ...(live.canUnits ? [{ key: "d", label: "", render: (u: UnitRow) => <Link className="text-xs font-semibold text-primary" href={`/admin/units?unitId=${u.unitId}`}>{t("Details")} <Icon name="arrowRight" /></Link> }] : []),
                { key: "x", label: "", render: (u) => live.canWrite && <span className="flex flex-wrap gap-1">{u.retryApply && <Btn size="sm" onClick={() => { setRetry({ phase: "apply", unitIds: [u.unitId], reason: "" }); }}>{t("Retry apply")}</Btn>}{u.retryRelease && <Btn size="sm" onClick={() => { setRetry({ phase: "release", unitIds: [u.unitId], reason: "" }); }}>{t("Retry release")}</Btn>}{u.reconcile && <Btn size="sm" disabled={pending} onClick={() => { run(() => reconcileUnits(r.id, r.version, [u.unitId]), t("Reconciled with the latest observation")); }}>{t("Reconcile")}</Btn>}</span> },
              ]} />
              <p className="mt-2 text-[11px] text-muted-foreground">{t("Retry and Reconcile appear only for units that are pending, failed or waiting for reconciliation. Reaching the deadline never stops real equipment by itself.")}</p>
            </Card>
            {r.recoveryCases.length > 0 && <Card title={t("Recovery cases")} sub={t("Earlier observed restrictions to reconcile explicitly")}>{r.recoveryCases.map((c) => <p key={c.id} className="text-[13px]">{c.unitId.slice(0, 8)} · <Badge tone={c.state === "resolved" ? "ok" : "warn"}>{recovery[c.state]}</Badge></p>)}</Card>}
          </div>
        ) : <Card title={t("Restriction")}><EmptyState title={t("Nothing selected")}>{t("Choose a restriction.")}</EmptyState></Card>}
      </div>
      <Modal open={!!retry} onClose={() => { setRetry(null); }} title={t(retry?.phase === "release" ? "Retry release" : "Retry apply")} footer={<><Btn onClick={() => { setRetry(null); }}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending || !retry?.reason.trim()} onClick={() => { if (r && retry) run(() => retryUnits(r.id, r.version, retry.unitIds, retry.phase, r.rulesVersion, retry.reason.trim()), t("Retry sent"), () => { setRetry(null); }); }}>{t("Retry")}</Btn></>}>
        <p className="text-xs text-muted-foreground">{t(retry?.phase === "release" ? "Sends a new remove command for the unit with rules version {rules}. An undeliverable unit returns Offline with nothing changed." : "Sends a new apply command for the unit with rules version {rules}. An undeliverable unit returns Offline with nothing changed.", { rules: r?.rulesVersion ?? "—" })}</p>
        <Field label={t("Reason")}><Textarea value={retry?.reason ?? ""} maxLength={1000} onChange={(e) => { if (retry) setRetry({ ...retry, reason: e.target.value }); }} /></Field>
      </Modal>
      {live.schedule && <ScheduleModal open={scheduling} onClose={() => { setScheduling(false); }} contracts={live.schedule} now={now} onDone={(id) => { setScheduling(false); nav({ restrictionId: id, status: null }); }} />}
    </Page>
  );
}

function ScheduleModal({ open, onClose, contracts, now, onDone }: Readonly<{ open: boolean; onClose: () => void; contracts: ScheduleContract[]; now: Date; onDone: (id: string) => void }>) {
  const i = useI18n(), { t } = i, zone = i.display.timeZone;
  const [pending, run] = useAction();
  const [contractId, setContractId] = useState("");
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [kind, setKind] = useState<Policy["kind"]>(TEMPERATURE_LIMIT);
  const [setpoint, setSetpoint] = useState("24");
  const [executeAfter, setExecuteAfter] = useState(() => {
    const p = zonedParts(new Date(now.getTime() + 25 * 3600 * 1000).toISOString(), zone); // a whole hour, 25 h ahead in the display zone
    return `${p.date}T${p.time.slice(0, 2)}:00`;
  });
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const k = contracts.find((c) => c.id === contractId);
  const chosen = k?.units.filter((u) => unitIds.includes(u.id)) ?? [];
  const range = commonRange(chosen);
  const sp = Number(setpoint);
  const at = executeAfter ? zonedInstant(executeAfter.slice(0, 10), executeAfter.slice(11, 16), zone) : "";
  const errors: Record<string, string> = {};
  if (!k) errors.contractId = t("Choose an eligible RTO contract");
  else if (k.invoices.length === 0) errors.contractId = t("This contract has no overdue unpaid invoice");
  else if (k.recipients === 0) errors.contractId = t("No active client can receive the notice");
  if (unitIds.length === 0) errors.unitIds = t("Choose at least one unit");
  if (kind === TEMPERATURE_LIMIT) {
    if (!range) errors.setpoint = t("The chosen units need a temperature range");
    else if (sharesNoSetpoint(range)) errors.setpoint = t("The chosen units share no temperature setting");
    else if (!(sp >= range.min && sp <= range.max)) errors.setpoint = t("Within {min}–{max} °C for the chosen units", { min: range.min, max: range.max });
  }
  if (!at || Date.parse(at) < now.getTime() + 24 * 3600 * 1000) errors.executeAfter = t("At least 24 hours from now");
  if (reason.trim().length === 0 || codePoints(reason) > 1000) errors.reason = t("1–1000 characters, shown to the customer");
  const save = () => {
    setTried(true);
    if (!k || Object.keys(errors).length > 0) return;
    run(() => {
      return scheduleRestriction({
        contractId: k.id,
        expectedContractVersion: k.version,
        causeInvoiceIds: k.invoices.map((x) => x.id),
        policy: kind === "power_off" ? { kind } : { kind, minimumCoolingSetpoint: sp },
        executeAfter: at,
        reason: reason.trim(),
        rulesVersion: k.rulesVersion,
        unitIds,
      });
    }, t("Restriction scheduled — the notice was sent"), (id) => { setTried(false); setUnitIds([]); setReason(""); onDone(id); });
  };
  return (
    <Modal open={open} onClose={onClose} title={t("Schedule restriction")} wide footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t("restriction::Schedule")}</Btn></>}>
      <Field label={t("Contract (eligible RTO)")} error={tried ? errors.contractId : undefined}><Select value={contractId} onChange={(e) => { setContractId(e.target.value); setUnitIds([]); }}><option value="">{t("Select…")}</option>{contracts.map((c) => <option key={c.id} value={c.id}>{c.label} · {t("rules {rules}", { rules: c.rulesVersion })}</option>)}</Select></Field>
      {k && <>
        <p className="text-xs">{t(k.recipients === 1 ? "Cause invoices (all overdue unpaid of the contract, fixed): {list} · notice to 1 active client" : "Cause invoices (all overdue unpaid of the contract, fixed): {list} · notice to {n} active clients", { list: k.invoices.length > 0 ? k.invoices.map((x) => x.number).join(", ") : t("none"), n: k.recipients })}</p>
        <div><p className="mb-1 text-[13px] font-semibold">{t("Units")}</p><div className="flex flex-col gap-1">{k.units.map((u) => <Check key={u.id} disabled={!!u.blocked} checked={unitIds.includes(u.id)} onChange={(on) => { setUnitIds(on ? [...unitIds, u.id] : unitIds.filter((x) => x !== u.id)); }} label={<span>{u.name} <span className="text-xs text-muted-foreground">{u.blocked ? `— ${u.blocked}` : null}{!u.blocked && u.temperature && `${String(u.temperature.min)}–${String(u.temperature.max)} °C`}{!u.blocked && !u.temperature && t("no temperature setpoint")}</span></span>} />)}</div>{tried && errors.unitIds && <p className="mt-1 text-xs text-crit">{errors.unitIds}</p>}</div>
      </>}
      <div className="grid-fluid" style={{ ["--min" as string]: "190px" }}>
        <Field label={t("Policy")}><Select value={kind} onChange={(e) => { setKind(oneOf([TEMPERATURE_LIMIT, "power_off"] as const, e.target.value, kind)); }}><option value="temperature_limit">{t("Temperature limit")}</option><option value="power_off">{t("Power off")}</option></Select></Field>
        {kind === TEMPERATURE_LIMIT && <Field label={t("Minimum cooling setpoint (°C)")} error={tried ? errors.setpoint : undefined}><Input type="number" value={setpoint} onChange={(e) => { setSetpoint(e.target.value); }} /></Field>}
        <Field label={t("Execute after")} error={tried ? errors.executeAfter : undefined} hint={t("The notice is sent now; at least 24 h ahead · times in {zone}", { zone })}><DateTimeSelect value={executeAfter} onChange={(v) => { setExecuteAfter(v); }} /></Field>
      </div>
      <Field label={t("Reason shown to the customer")} error={tried ? errors.reason : undefined}><Textarea value={reason} maxLength={1000} onChange={(e) => { setReason(e.target.value); }} placeholder={t("Demo: invoice overdue since 2026-09-10")} /></Field>
    </Modal>
  );
}
