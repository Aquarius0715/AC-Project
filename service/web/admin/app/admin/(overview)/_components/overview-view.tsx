"use client";
const OPEN_UNITS = "Open units";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Banner, Btn, Card, Kpi, Page, Select, TextLink, cx, SearchSelect } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { DateTimeSelect } from "@ac/web/components/TimeSelect";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { axisRows, billingView, forecastView, jobRows, kpisFrom, overviewLinks, type AdminSummary, type AxisRow } from "@ac/web/lib/adminSummary";
import { Icon } from "@ac/web/components/Icon";
import { ExplainCard } from "@ac/web/components/ExplainCard";

interface Live {
  period: { kind: string; from: string; to: string; error: string | null; label: string }; custom: { from: string; to: string };
  customers: { id: string; name: string }[] | null; customerId: string | null; properties: { id: string; name: string }[] | null; propertyId: string | null;
  summary: AdminSummary | null; asOf: string | null;
  explains: boolean; // the deployment has a model for the AI explanation (IR1064)
  waiting: number | null; // requests waiting for HQ, any requested time (IR611); null without job.read
}
const PERIODS = [{ id: "today", label: "Today" }, { id: "7d", label: "Last 7 days" }, { id: "30d", label: "Last 30 days" }, { id: "custom", label: "Custom" }];
const barTone: Record<AxisRow["tone"], string> = { muted: "bg-muted-foreground/30", ok: "bg-ok", unknown: "bg-unknown" };

// The custom period's two ends. Each is kept here too, so a picker shows its choice while the page reads the new period.
function CustomPeriod({ from, to }: Readonly<{ from: string; to: string }>) {
  const t = useT();
  const patch = useUrlPatch();
  const [range, setRange] = useState({ from, to });
  return (
    <span role="group" aria-label={t("Custom period")} className="flex flex-wrap items-center gap-1 text-xs">
      <DateTimeSelect aria-label={t("From")} value={range.from} onChange={(v) => { setRange((r) => ({ ...r, from: v })); patch({ from: v || null }); }} />–
      <DateTimeSelect aria-label={t("To")} value={range.to} onChange={(v) => { setRange((r) => ({ ...r, to: v })); patch({ to: v || null }); }} />
    </span>
  );
}

/** The HQ dashboard (FR-A01, DD-A01, Figma Admin 01) from one admin.summary: scope and period in the URL. Texts in the
user's display language; the as-of time and the period come formatted from the page (IR289). */
export function AdminOverviewView({ live }: Readonly<{ live: Live }>) {
  const t = useT();
  const router = useRouter();
  const patch = useUrlPatch();
  const s = live.summary;
  const links = overviewLinks({ customerId: live.customerId, propertyId: live.propertyId, period: live.period.error ? undefined : { from: live.period.from, to: live.period.to } });
  return (
    // HQ watches everything on a 1920 px screen: up to 1600 px, where the nine figures fit one row (IR898)
    <Page className="max-w-[1600px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {live.customers && (
            <SearchSelect label={t("Customer")} className="w-56 text-xs font-semibold" value={live.customerId ?? ""} onChange={(v) => { patch({ customerId: v || null, propertyId: null }); }}
              options={[{ id: "", label: t("Customer: All") }, ...live.customers.toSorted((x, y) => x.name.localeCompare(y.name)).map((c) => ({ id: c.id, label: t("Customer: {name}", { name: c.name }) }))]} />
          )}
          {live.customers && (
            <SearchSelect label={t("Property")} className="w-56 text-xs font-semibold" disabled={!live.properties} value={live.propertyId ?? ""} onChange={(v) => { patch({ propertyId: v || null }); }}
              options={[{ id: "", label: t("Property: All") }, ...(live.properties ?? []).toSorted((x, y) => x.name.localeCompare(y.name)).map((p) => ({ id: p.id, label: t("Property: {name}", { name: p.name }) }))]} />
          )}
          <Select aria-label={t("Period")} className="w-auto text-xs font-semibold" value={live.period.kind} onChange={(e) => { patch({ period: e.target.value === "today" ? null : e.target.value, ...(e.target.value !== "custom" && { from: null, to: null }) }); }}>
            {PERIODS.map((p) => <option key={p.id} value={p.id}>{t("Period: {period}", { period: t(p.label) })}</option>)}
          </Select>
          {live.period.kind === "custom" && (
            <CustomPeriod from={live.custom.from} to={live.custom.to} />
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">{live.asOf && <span>{live.asOf}</span>}<Btn size="sm" onClick={() => { router.refresh(); }}><Icon name="refresh" />{t("Refresh")}</Btn></div>
      </div>
      {live.period.error && <Banner tone="warn">{t("{error} — choose another period.", { error: live.period.error })}</Banner>}
      {s && live.explains && (
        <ExplainCard key={[live.period.kind, live.custom.from, live.custom.to, live.customerId, live.propertyId].join("|")} hint={t("The figures of this page, the open alerts and the period before, in plain words.")}
          request={{ kind: "overview", from: live.period.from, to: live.period.to, customerId: live.customerId, propertyId: live.propertyId }} />
      )}
      {s && <Sections s={s} links={links} waiting={live.waiting} />}
    </Page>
  );
}

function Sections({ s, links, waiting }: Readonly<{ s: AdminSummary; links: ReturnType<typeof overviewLinks>; waiting: number | null }>) {
  const t = useT();
  const k = kpisFrom(s, t);
  const f = forecastView(s.energyForecast, t);
  const axes = axisRows(s, links, t);
  const bill = billingView(s);
  const half = Math.ceil(10 / 2);
  const jobs = jobRows(s.jobCounts, links, t);
  return (
    <>
      {s.total === 0 && <Banner tone="warn">{t("Zero units in scope — nothing to show yet.")}</Banner>}
      {/* each figure with its unit small beside it (IR898): "65.8 kWh", "120.00 MYR" and "18 online" wrapped onto two lines */}
      <div className="grid-fluid" style={{ ["--min" as string]: "140px" }}>
        {/* what waits for HQ whatever the period: requests to book, offers declined or expired, follow-ups to classify (IR611) */}
        {waiting !== null && <Kpi label={t("Waiting for HQ")} value={waiting} tone={waiting ? "warn" : undefined} sub={t("requests to book or reassign · any requested time")} href={links.waiting} link={t("Open requests")} />}
        <Kpi label={t("Active customers")} value={k.customers} sub={t("with Active status")} />
        <Kpi label={t("Target units")} value={k.units} sub={t("Running {on} · Stopped {off} · Unknown {unknown} · archived excluded", { on: k.on, off: k.off, unknown: k.unknown })} href={links.units} link={t(OPEN_UNITS)} />
        <Kpi label={t("Operation rate")} value={k.rate} sub={t("Running {on} / known {known} · unknown {unknown} not in denominator", { on: k.on, known: k.on + k.off, unknown: k.unknown })} href={links.power("on")} link={t("Units running")} />
        <Kpi label={t("Unresolved alerts")} value={k.alerts} tone={k.alerts ? "warn" : undefined} sub={t("open or acknowledged · critical and warning")} href={links.alerts} link={t("View alerts")} />
        <Kpi label={t("Energy used (actual)")} value={k.kwh} unit={k.kwhUnit} sub={k.kwhSub} href={links.energy} link={t("Energy analysis")} />
        <Kpi label={t("Overdue billing")} value={k.billing} unit={k.billingUnit} tone={!bill.forbidden && bill.overdue ? "crit" : undefined} sub={k.billingSub} href={bill.forbidden ? undefined : links.billing} link={bill.forbidden ? undefined : t("Open overdue")} />
        <Kpi label={t("Maintenance jobs (period)")} value={k.jobs} sub={jobs.filter((j) => j.count).map((j) => `${j.label} ${String(j.count)}`).join(" · ") || t("no jobs in the period")} href={links.jobs()} link={t("Open jobs")} />
        <Kpi label={t("Connection")} value={k.online} unit={t("Online")} sub={t("offline {offline} · unknown/connecting/error {unknown}", { offline: k.offline, unknown: k.connUnknown })} href={links.connection("online")} link={t(OPEN_UNITS)} />
      </div>
      <Card title={<span className="flex flex-wrap items-center gap-2">{t("Energy-saving forecast")} <Badge tone="warn">{t("Forecast (prorated assumed baseline, demo)")}</Badge></span>} action={<TextLink href={links.energy}>{t("Energy analysis")} <Icon name="arrowRight" /></TextLink>}>
        {f.state === "ok" ? (
          <>
            <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>
              <Tile label={t("Forecast savings")} value={f.saved.text} tone={f.saved.tone} sub={t("kWh this period")} />
              <Tile label={t("Forecast saving rate")} value={f.rate.text} tone={f.rate.tone} sub={t("saved ÷ predicted baseline")} />
              <Tile label={t("Predicted baseline")} value={f.baseline.value} sub={f.baseline.sub} />
              <Tile label={t("Predicted actual")} value={f.actual.value} sub={f.actual.sub} />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">{t("Coverage {coverage} (valid ÷ expected unit-minutes)", { coverage: f.coverage })}{f.warnings.map((w) => <Badge key={w} tone="primary">{w}</Badge>)}</p>
          </>
        ) : <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">{f.text}{f.warnings.map((w) => <Badge key={w} tone="muted">{w}</Badge>)}</p>}
        <p className="mt-2 text-[11px] text-muted-foreground">{t("A forecast, not a measured saving. Actual results for the period are in the “Energy used” KPI; baseline comparison lives in Energy analysis.")}</p>
      </Card>
      <div className="grid-fluid" style={{ ["--min" as string]: "420px" }}>
        <Card title={t("Operation (power state)")} action={<TextLink href={links.units}>{t(OPEN_UNITS)} <Icon name="arrowRight" /></TextLink>}><Axis rows={axes.power} /><p className="mt-2 text-[11px] text-muted-foreground">{axes.rateNote}</p></Card>
        <Card title={t("Connection")} action={<TextLink href={links.units}>{t(OPEN_UNITS)} <Icon name="arrowRight" /></TextLink>}><Axis rows={axes.connection} /><p className="mt-2 text-[11px] text-muted-foreground">{t("Connection is a separate axis from power state: an online unit can still have unknown power (no power sensor).")}</p></Card>
      </div>
      <div className="grid-fluid" style={{ ["--min" as string]: "420px" }}>
        <Card title={t("Maintenance jobs by status — this period")} action={<TextLink href={links.jobs()}>{t("Open jobs")} <Icon name="arrowRight" /></TextLink>}>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            {[jobs.slice(0, half), jobs.slice(half)].map((col, i) => (
                <div key={i} className="rounded-xl border border-line">{col.map((j) => <Link key={j.status} href={j.href} className="flex justify-between border-t border-line px-3 py-1.5 text-[13px] first:border-0 hover:bg-surface2"><span className="text-muted-foreground">{j.label}</span><b>{j.count}</b></Link>)}</div>
              ))}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{t("Jobs whose requested time starts in the period. The status rows open the Jobs tab with that stage, the scope and the period.")}</p>
        </Card>
        <Card title={t("Billing — unpaid by currency")} action={!bill.forbidden && <TextLink href={links.billing}>{t("Open overdue")} <Icon name="arrowRight" /></TextLink>}>
          {bill.forbidden ? <p className="text-[13px] text-muted-foreground">{t("Hidden — your role cannot read billing.")}</p> : (
            <div className="rounded-xl border border-line">
              <div className="flex justify-between px-3 py-1.5 text-[13px]"><span className="text-muted-foreground">{t("Overdue invoices")}</span><b>{bill.overdue}</b></div>
              {bill.rows.map((r) => <div key={r.currency} className="flex justify-between border-t border-line px-3 py-1.5 text-[13px]"><span className="text-muted-foreground">{t("{currency} (unpaid)", { currency: r.currency })}</span><b className="text-crit">{r.text}</b></div>)}
              {bill.rows.length === 0 && <div className="border-t border-line px-3 py-1.5 text-[13px] text-muted-foreground">{t("Nothing unpaid past due.")}</div>}
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">{t("Unpaid amounts are listed per currency and never added across currencies. Open overdue lists every overdue invoice, whatever the period.")}</p>
        </Card>
      </div>
      <p className="text-[11px] text-muted-foreground">{t("The links keep the customer and property. Units, alerts and unpaid invoices are current, so their lists ignore the period; Back returns here with it.")}</p>
    </>
  );
}

function Tile({ label, value, sub, tone }: Readonly<{ label: string; value: string; sub: string; tone?: "ok" | "crit" | "muted" }>) {
  return <div className="rounded-xl bg-surface2 p-3"><div className="text-[11px] text-muted-foreground">{label}</div><b className={cx(tone === "ok" && "text-ok", tone === "crit" && "text-crit")}>{value}</b><div className="text-[10px] text-muted-foreground">{sub}</div></div>;
}

function Axis({ rows }: Readonly<{ rows: AxisRow[] }>) {
  const t = useT();
  return (
    <>
      <div className="mb-2 flex h-2.5 w-full overflow-hidden rounded-full bg-surface2" role="img" aria-label={rows.map((r) => `${r.label} ${String(r.count)}`).join(", ")}>
        {rows.map((r) => (r.pct > 0 ? <div key={r.key} className={barTone[r.tone]} style={{ width: `${String(r.pct)}%` }} /> : null))}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1 text-[13px]">
          <span className="flex items-center gap-2"><i className={cx("inline-block h-2 w-2 rounded-full", barTone[r.tone])} />{r.label}</span>
          {/* a word, not the list's filter ("powerState=on"); the name says which units (IR577) */}
          <span className="flex min-w-0 items-center gap-3"><Link href={r.href} aria-label={t("View the units: {state}", { state: r.label })} className="min-w-0 text-[11px] text-primary hover:underline">{t("View")} <Icon name="arrowRight" /></Link><b>{r.count}</b></span>
        </div>
      ))}
    </>
  );
}
