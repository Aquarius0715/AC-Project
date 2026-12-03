"use client";

import { useState } from "react";
import { Badge, BarChart, Banner, Btn, Card, Check, Choice, DataTable, DemoBadge, Field, Kpi, LinkButton, Modal, Page, Select, SummaryList, Tabs, TextLink, Plain } from "@ac/web/components/ui";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { klLocal, one, type SummaryView } from "@ac/web/lib/energy";
import type { CompareRow, Period, PeriodKind, UseRow } from "@ac/web/lib/clientEnergy";
import { intlTag, LOCALES } from "@ac/web/lib/i18n";
import { useLocale, useT } from "@ac/web/components/I18n";
import { exportReport, type ReportFile, type ReportInput } from "../actions";
import { keysOf } from "@ac/web/lib/keysOf";
import { oneOf } from "@ac/web/lib/oneOf";
import { Icon } from "@ac/web/components/Icon";
import { DateTimeSelect } from "@ac/web/components/TimeSelect";

export interface EnergyLive {
  units: { id: string; name: string }[]; unitIds: string[]; period: Period; baselines: { id: string; label: string }[]; baselineId: string | null;
  summary: SummaryView | null; raw?: { kWh: number | null; baseline: number | null; tariff: string; factor: string | null; coverage: number | null };
  daily: { label: string; actual: number | null; baseline: number | null }[]; top: UseRow[];
  /** the page opened on the period's highest-use AC, as none was chosen (IR815) */
  isTopDefault: boolean; compare: { rows: CompareRow[]; series: number[][] | null } | null;
  properties: { id: string; name: string }[]; prefs: { locale: string; timezone: string; monthlyReportEmail: boolean } | null; lastMonth: string; query: string; error?: string;
}
const colors = ["#005bea", "#f59e0b", "#10b981", "#8b5cf6"];

/** The savings colour: an increase warns, a saving is OK; nothing when the baseline is not comparable. */
function savingTone(s: { comparable: boolean; increase: boolean }): "warn" | "ok" | undefined {
  if (!s.comparable) return undefined;
  return s.increase ? "warn" : "ok";
}
/** Energy & cost (FR-C06) in API mode: the period, units (up to 4) and baseline live in the URL; every figure comes from
energy.summary (IR68 wording: Reduction / Increase / No change / Cannot calculate). */
function savingClass(s: { comparable: boolean; increase: boolean }): string {
  if (!s.comparable) return "text-muted-foreground";
  return s.increase ? "text-warn" : "text-ok";
}
/** The chart's title names a baseline only when one is chosen (otherwise only actual energy is drawn). */
function chartTitle(isMulti: boolean, hasBaseline: boolean): string {
  if (isMulti) return "Daily actual energy by unit";
  return hasBaseline ? "Daily energy — Actual vs Baseline" : "Daily energy";
}

export function EnergyView({ live }: Readonly<{ live: EnergyLive }>) {
  const t = useT();
  const nav = useUrlPatch();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [exporting, setExporting] = useState(false);
  const [from, setFrom] = useState(klLocal(live.period.from));
  const [to, setTo] = useState(klLocal(live.period.to));
  const s = live.summary;
  const r = live.raw;
  const noSavings = t(live.baselineId ? "Cannot calculate — baseline not comparable for this period" : "No baseline selected");
  const names = new Map(live.units.map((u) => [u.id, u.name]));
  const setUnits = (ids: string[]) => { nav({ unitIds: ids.join(","), baselineId: null }); };
  const isMulti = live.unitIds.length > 1;
  const subject = isMulti ? t("{n} units", { n: live.unitIds.length }) : names.get(live.unitIds[0] ?? "") ?? "—";
  const chartSub = t(r?.baseline === null ? "kWh per day · {subject}" : "kWh per day · {subject} · baseline shown as an even daily share", { subject });
  const days = t(live.period.days === 1 ? "{n} day" : "{n} days", { n: live.period.days });
  if (live.units.length === 0) return <Page><Banner>{t("No air conditioner is registered yet — energy appears here once HQ adds your units.")}</Banner></Page>;
  // the card's body: no readings, the chart (per unit, or actual against the baseline) or the table
  const chartBody = (summary: NonNullable<typeof live.summary>, raw: NonNullable<typeof live.raw>) => {
    // only days without a valid reading (null) count: 0 kWh is a measured day of an AC that stayed off
    if (view === "chart" && live.daily.every((d) => d.actual === null)) return <p className="rounded-xl bg-surface2 p-4 text-center text-[13px] text-muted-foreground">{t("No valid power readings in this period — the chart appears once the units report minute readings (coverage {coverage}).", { coverage: summary.coverage })}</p>;
    if (view === "chart") {
      if (isMulti) return live.compare?.series ? <BarChart labels={live.daily.map((d) => d.label)} series={live.compare.series} names={live.unitIds.map((u) => names.get(u) ?? u)} unit="kWh" height={200} colors={colors} /> : <p className="text-[13px] text-muted-foreground">{t("The per-unit daily chart covers up to 7 days — see the table for this period.")}</p>;
      return raw.baseline === null ? <BarChart labels={live.daily.map((d) => d.label)} series={[live.daily.map((d) => d.actual)]} names={[t("Actual (measured)")]} colors={["#005bea"]} unit="kWh" height={200} /> : <BarChart labels={live.daily.map((d) => d.label)} series={[live.daily.map((d) => d.baseline), live.daily.map((d) => d.actual)]} names={[t("Baseline (normal operation)"), t("Actual (measured)")]} unit="kWh" height={200} />;
    }
    return isMulti && live.compare ? (
              <DataTable rows={live.compare.rows} rowKey={(x) => x.unitId} cols={[
                { key: "u", label: t("Unit"), render: (x) => <b>{x.name}</b> }, { key: "a", label: t("Actual (kWh)"), render: (x) => x.actual }, { key: "b", label: t("Baseline (kWh)"), render: (x) => x.baseline },
                { key: "d", label: t("Difference vs baseline"), render: (x) => <Badge tone={x.tone}>{x.difference}</Badge> }, { key: "c", label: t("Coverage"), render: (x) => x.coverage },
              ]} />
            ) : (
              <DataTable rows={live.daily} rowKey={(d) => d.label} cols={[
                { key: "d", label: t("Day"), render: (d) => d.label }, { key: "a", label: t("Actual (kWh)"), render: (d) => (d.actual === null ? "—" : one(d.actual)) },
                // the baseline column only with a baseline, as the chart draws it (a column of dashes said nothing; UI/UX loop R70)
                ...(raw.baseline === null ? [] : [{ key: "b", label: t("Baseline (kWh)"), render: (d: (typeof live.daily)[number]) => (d.baseline === null ? "—" : one(d.baseline)) }]),
              ]} />
            );
  };
  return (
    <Page>
      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Btn size="sm" className="order-last ml-auto" onClick={() => { setExporting(true); }}><Icon name="download" />{t("Export")}</Btn>
          <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">{t("Period")}</span>
            <Tabs value={live.period.kind} onChange={(k: PeriodKind) => { nav({ period: k === "7d" ? null : k, from: null, to: null }); }} tabs={[{ id: "today", label: t("Today") }, { id: "7d", label: t("7d") }, { id: "30d", label: t("30d") }, { id: "custom", label: t("Custom") }]} />
          </div>
          <span className="text-xs text-muted-foreground">{live.period.label}</span>
        </div>
        {live.period.kind === "custom" && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {/* the periods are Kuala Lumpur days (REV18-035), so the custom range is typed in Kuala Lumpur time and says so */}
            <Field label={t("From")} hint="Asia/Kuala_Lumpur"><DateTimeSelect value={from} onChange={(v) => { setFrom(v); }} /></Field>
            <Field label={t("To")} hint="Asia/Kuala_Lumpur"><DateTimeSelect value={to} onChange={(v) => { setTo(v); }} /></Field>
            {/* off until a bound changes, as MRV's Apply is: applying the period already shown changes nothing (UI/UX loop R122) */}
            <Btn size="sm" variant="primary" disabled={from === klLocal(live.period.from) && to === klLocal(live.period.to)} onClick={() => { nav({ period: "custom", from, to }); }}>{t("Apply")}</Btn>
            {live.period.error && <span className="text-xs text-crit">{live.period.error}</span>}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
          <span className="text-xs text-muted-foreground">{t("Baseline")}</span>
          <Select aria-label={t("Baseline")} className="w-auto" value={live.baselineId ?? "none"} onChange={(e) => { nav({ baselineId: e.target.value }); }}>
            {live.baselines.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}<option value="none">{t("No baseline")}</option>
          </Select>
          {live.baselines.length === 0 && <span className="text-[11px] text-muted-foreground">{t("No baseline covers exactly these units — actual energy stays viewable.")}</span>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-xs text-muted-foreground">{t("Units")}</span>
          {live.unitIds.map((u) => <Badge key={u} tone="primary">{names.get(u)}{live.unitIds.length > 1 && <Plain touch type="button" aria-label={t("Remove {name}", { name: names.get(u) ?? "" })} className="ml-1" onClick={() => { setUnits(live.unitIds.filter((x) => x !== u)); }}><Icon name="close" /></Plain>}</Badge>)}
          {live.unitIds.length < 4 && (
            <Select aria-label={t("Compare unit")} className="w-auto" value="" onChange={(e) => { if (e.target.value) setUnits([...live.unitIds, e.target.value]); }}>
              <option value="">{t("Add a unit to compare")}</option>{live.units.filter((u) => !live.unitIds.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          )}
          <span className="text-[11px] text-muted-foreground">{t(live.isTopDefault ? "Showing the AC that used the most in this period · up to 4 units" : "up to 4 units")}</span>
        </div>
      </Card>
      {live.error && <Banner tone="warn">{live.error}</Banner>}
      {s && r && <>
        <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>
          <Kpi label={t("Actual energy")} value={r.kWh === null ? "—" : one(r.kWh)} unit={r.kWh === null ? undefined : "kWh"} sub={t("{subject} · {days} · coverage {coverage}", { subject, days, coverage: s.coverage })} />
          <Kpi label={t("Estimated cost")} value={s.cost.split(" ", 1)[0]} unit={s.cost === "—" ? undefined : s.cost.split(" ", 2)[1]} sub={s.rate ? t("avg {rate} · {tariff} · taxes excluded", { rate: s.rate, tariff: r.tariff }) : t("{tariff} · taxes excluded", { tariff: r.tariff })} />
          <Kpi label={t("Savings vs baseline")} value={s.comparable ? s.difference : "—"} tone={savingTone(s)}
            sub={s.comparable ? t("{percent} · {cost} vs {baseline} baseline", { percent: s.percent, cost: s.savedCost, baseline: s.baseline }) : noSavings} />
          <Kpi label={t("Data coverage")} value={s.coverage} sub={t(r.coverage === 1 ? "All expected minutes observed" : "Missing readings are not filled in")} />
        </div>
        <Card title={t(chartTitle(isMulti, live.baselineId !== null))} sub={isMulti ? t("kWh per day · max 4 units · baselines are compared in the table") : chartSub}
          action={<Tabs value={view} onChange={setView} tabs={[{ id: "chart", label: t("Chart") }, { id: "table", label: t("Table") }]} />}>
          {chartBody(s, r)}
          {isMulti && <p className="mt-3 text-[11px] text-muted-foreground">{t("Totals across units are shown only when all units share the same calculation boundary; increases are labelled, never shown as a negative saving.")}</p>}
          {s.warnings.length > 0 && <div className="mt-3"><Banner tone="warn">{s.warnings.join(" · ")}</Banner></div>}
          <details className="mt-3 text-[12px]"><summary className="cursor-pointer font-semibold text-muted-foreground">{t("Calculation conditions")}</summary><div className="mt-2"><SummaryList items={s.conditions} /></div></details>
        </Card>
        <TopUsers live={live} show={(id) => { setUnits([id]); }} add={(id) => { setUnits([...live.unitIds, id]); }} />
        <Card title={t("Carbon impact")} sub={t("Same period & units as above · {factor}", { factor: r.factor ?? t("emission factor missing") })} action={<LinkButton size="sm" href={`/customer/energy/offsets?${live.query}`}>{t("Offset these emissions")}<Icon name="arrowRight" /></LinkButton>}>
          <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>
            <div><div className="text-xs text-muted-foreground">{t("Estimated emissions")}</div><div className="text-2xl font-bold">{s.emissions}</div><div className="text-[11px] text-muted-foreground">{r.kWh === null ? t("no valid readings") : t("{kWh} kWh actual × factor", { kWh: one(r.kWh) })}</div></div>
            <div><div className="text-xs text-muted-foreground">{t("Estimated savings vs baseline")}</div><div className={`text-2xl font-bold ${savingClass(s)}`}>{s.savedEmissions}</div><div className="text-[11px] text-muted-foreground">{s.comparable ? `${s.baseline} → ${s.actual}` : t("needs a comparable baseline")}</div></div>
            <div><div className="text-xs text-muted-foreground">{t("Offsets")} <Badge tone="muted">{t("Optional")}</Badge></div><div className="text-[13px]">{t("Get a demo quote and request an offset for these emissions — demo only")}</div></div>
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">{t("Estimates only. Savings are not a tradable balance and are not converted into carbon credits.")}</p>
        </Card>
      </>}
      {exporting && <ExportModal live={live} onClose={() => { setExporting(false); }} />}
    </Page>
  );
}

const percent = (x: number | null) => (x === null ? "—" : `${String(Math.round(x * 100))}%`);
/** The ACs that used the most in the period (IR803): where to look first when energy or cost is high. Show opens one AC
in the charts above; Compare adds it to the selection (up to four). */
function TopUsers({ live, show, add }: Readonly<{ live: EnergyLive; show: (id: string) => void; add: (id: string) => void }>) {
  const t = useT();
  if (live.top.length < 2) return null;
  const isFull = live.unitIds.length >= 4;
  return (
    <Card title={t("Highest use in this period")} sub={t("All your ACs, by measured energy — start a review with the top ones")}>
      <DataTable<UseRow> rowKey={(r) => r.unitId} rows={live.top} cols={[
        { key: "n", label: t("AC"), render: (r) => <b>{r.name}</b> },
        { key: "k", label: t("Energy"), render: (r) => `${one(r.kWh)} kWh` },
        { key: "s", label: t("Share of measured"), render: (r) => percent(r.share) },
        { key: "c", label: t("Data coverage"), render: (r) => <span className={r.coverage !== null && r.coverage < 0.8 ? "text-warn" : undefined}>{percent(r.coverage)}</span> },
        { key: "a", label: "", render: (r) => {
          const isShown = live.unitIds.includes(r.unitId);
          // the review ends where the AC is controlled: its screen, for the setting or a schedule (IR900)
          return <span className="flex flex-wrap items-center gap-2">
            <Btn size="sm" disabled={isShown && live.unitIds.length === 1} onClick={() => { show(r.unitId); }}>{t("Show")}</Btn>
            {!isShown && !isFull && <Btn size="sm" variant="ghost" onClick={() => { add(r.unitId); }}>{t("Compare")}</Btn>}
            <TextLink href={`/customer/units/${r.unitId}`} className="text-xs">{t("Open control")} <Icon name="arrowRight" /></TextLink>
          </span>;
        } },
      ]} />
      <p className="mt-2 text-[11px] text-muted-foreground">{t("Low coverage means missing readings: that AC may have used more than shown.")}</p>
    </Card>
  );
}

const sectionLabel = { energy_cost: "Energy & cost by AC (kWh, MYR)", month_comparison: "Comparison with last month", co2_offsets: "CO₂ and offsets", alerts_maintenance: "Alerts & maintenance done" } as const;

function ExportModal({ live, onClose }: Readonly<{ live: EnergyLive; onClose: () => void }>) {
  type Section = keyof typeof sectionLabel;
  const t = useT();
  const locale = useLocale();
  const [pending, run] = useAction();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(`${live.lastMonth}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
  const [month, setMonth] = useState(live.lastMonth);
  const [props, setProps] = useState(live.properties.map((p) => p.id));
  const [sections, setSections] = useState<Section[]>(["energy_cost", "month_comparison", "co2_offsets"]);
  const [format, setFormat] = useState<"pdf" | "csv">("pdf");
  const [email, setEmail] = useState(live.prefs?.monthlyReportEmail ?? false);
  const [file, setFile] = useState<ReportFile | null>(null);
  const label = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(intlTag(locale), { month: "long", year: "numeric", timeZone: "UTC" });
  const sectionError = sections.length === 0 ? t("Choose at least one section") : undefined;
  const errorText = props.length === 0 ? t("Choose at least one location") : sectionError;
  const download = () => {
    const input: ReportInput = { propertyIds: props, month, sections, format };
    const prefs = live.prefs && email !== live.prefs.monthlyReportEmail ? { locale: oneOf(LOCALES, live.prefs.locale, "en"), timezone: live.prefs.timezone, value: email } : null;
    run(() => exportReport(input, prefs), t("Report ready"), setFile);
  };
  return (
    <Modal open onClose={onClose} title={t("Export report")} footer={<><Btn onClick={onClose}>{t("Close")}</Btn>{!file && <Btn variant="primary" disabled={pending || !!errorText} onClick={download}>{t("Download")}</Btn>}</>}>
      {file ? (
        <div className="flex flex-col gap-3">
          <Banner tone="ok" action={<DemoBadge />}><b>{t("Report ready")}</b><div className="text-xs">{t("{file} · {kb} KB · {format} — a demo file: nothing is downloaded or e-mailed.", { file: file.fileName, kb: Math.max(1, Math.round(file.size / 1024)), format: file.mime === "text/csv" ? "CSV" : "PDF" })}</div></Banner>
          {live.prefs && email !== live.prefs.monthlyReportEmail && <p className="text-xs text-muted-foreground">{t(email ? "Monthly e-mail turned on in your preferences." : "Monthly e-mail turned off in your preferences.")}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label={t("Month")} hint={t("Completed months only")}><Select value={month} onChange={(e) => { setMonth(e.target.value); }}>{months.map((m) => <option key={m} value={m}>{label(m)}</option>)}</Select></Field>
          <Field label={t("Locations")}><div className="flex flex-wrap gap-3">{live.properties.map((p) => <Check key={p.id} label={p.name} checked={props.includes(p.id)} onChange={(on) => { setProps(on ? [...props, p.id] : props.filter((x) => x !== p.id)); }} />)}</div></Field>
          <Field label={t("Include")}><div className="flex flex-col gap-1">{keysOf(sectionLabel).map((k) => <Check key={k} label={t(sectionLabel[k])} checked={sections.includes(k)} onChange={(on) => { setSections(on ? [...sections, k] : sections.filter((x) => x !== k)); }} />)}</div></Field>
          <Field label={t("Format")}><Choice value={format} onChange={(v: "pdf" | "csv") => { setFormat(v); }} options={[{ id: "pdf", label: "PDF" }, { id: "csv", label: t("CSV (raw data)") }]} /></Field>
          {live.prefs && <Check label={t("Email this report to me every month")} checked={email} onChange={setEmail} />}
          {errorText && <p className="text-xs text-crit">{errorText}</p>}
        </div>
      )}
    </Modal>
  );
}
