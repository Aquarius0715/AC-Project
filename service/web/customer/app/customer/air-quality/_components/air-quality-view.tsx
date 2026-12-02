"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Banner, Btn, Card, ConnBadge, cx, DataTable, EmptyState, Field, LineChart, LinkButton, Modal, Page, Select, SummaryList, Tabs, TextLink, Plain } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import {
  airChartGroups, airMetrics, airNumber, airPeriods, metricInfo, toggleAirMetric, ventDurations, ventMethods, type AirChartSeries, type AirMetric, type AirPeriod, type AirRow, type MetricCard, type VentMethod,
} from "@ac/web/lib/air";
import { logVentilation } from "../actions";
import { Icon, type IconName } from "@ac/web/components/Icon";
import { oneOf } from "@ac/web/lib/oneOf";
import { byCount } from "@ac/web/lib/i18n";
import { entryOf } from "@ac/web/lib/lookup";

type Tone = MetricCard["feed"]["tone"];
export interface AirLive {
  rooms: { key: string; spaceId: string | null; label: string; units: { id: string; name: string }[] }[];
  roomKey: string; unitId: string; unitName: string; path: string; spaceId: string | null;
  connection: "online" | "offline" | "unknown" | "connecting" | "error"; updated: string; freshAir: boolean;
  cards: MetricCard[]; strip: { tone: "warn" | "primary"; title: string; text: string }; clean: string | null;
  allergen: { title: string; badge: { text: string; tone: Tone; icon: IconName }; text: string };
  /** the first metric of the chart, and every metric shown in it (IR689) */
  metric: AirMetric; metrics: AirMetric[]; period: AirPeriod;
  chart: {
    title: string; sub: string; labels: string[]; times: string[]; series: AirChartSeries[]; gaps: boolean;
  };
  /** one table per metric of the chart: the slots newest first, empty ones merged */
  tables: { metric: AirMetric; label: string; unit: string; rows: AirRow[] }[];
  co2Now: string | null;
  history: { rows: { id: string; text: string; co2: string; by: string; when: string }[]; total: number } | null;
}

/** Air quality (FR-C07) in API mode: the room's sensor readings with read-time quality, the IR99 guidance, the IR98
allergen observation, the series of one metric and the manual ventilation log (IR110 — nothing is sent to the AC).
Texts in the user's display language (IR266). */
export function AirQualityView({ live }: Readonly<{ live: AirLive | null }>) {
  const t = useT();
  const patch = useUrlPatch();
  const router = useRouter();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [open, setOpen] = useState(false);
  // each metric press starts from the last choice, not from the page the server last sent: two quick presses (Temp,
  // then Humidity) built the second URL from the old metrics and lost the first one. A new page from the server resets it.
  const metrics = live?.metrics ?? [];
  const [chosen, setChosen] = useState(metrics);
  const [sent, setSent] = useState(metrics);
  if (sent !== metrics && live) {
    setSent(metrics);
    setChosen(metrics);
  }
  if (!live) {
    return <Page><EmptyState title={t("No air conditioners yet")} action={<LinkButton href="/customer/properties" size="sm">{t("Units & locations")}</LinkButton>}>{t("Air quality is read from the sensors of your units. Once a unit is registered its readings appear here.")}</EmptyState></Page>;
  }
  const room = live.rooms.find((r) => r.key === live.roomKey) ?? live.rooms[0];
  const c = live.chart;
  const pickRoom = (key: string) => {
    const r = live.rooms.find((x) => x.key === key);
    const first = r?.units[0];
    if (r && first) patch({ spaceId: r.spaceId, unitId: first.id });
  };
  const noValid = (l: AirChartSeries) => byCount(l.readings, {
    none: t("No valid {metric} readings in this window — missing data is never drawn as a line.", { metric: l.name }),
    one: t("No valid {metric} readings in this window (1 reading without a valid value) — missing data is never drawn as a line.", { metric: l.name, n: 1 }),
    many: t("No valid {metric} readings in this window ({n} readings without a valid value) — missing data is never drawn as a line.", { metric: l.name, n: l.readings }),
  });
  const shown = c.series.filter((l) => l.hasSensor && l.valid);
  // a chip or a card puts its metric in the chart or takes it out; "All" shows the four, or goes back to the first one
  const choose = (next: AirMetric[]) => { setChosen(next); patch({ metric: next.join(",") }); };
  const press = (metric: AirMetric) => { choose(toggleAirMetric(chosen, metric)); };
  const allOn = airMetrics.every((k) => chosen.includes(k));
  const pressAll = () => { choose(allOn ? chosen.slice(0, 1) : [...airMetrics]); };
  const groups = airChartGroups(shown);
  const stacked = groups.length > 1;
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{t("Viewing")}</span>
          <Select aria-label={t("Room")} className="w-auto py-1.5 font-semibold" value={live.roomKey} onChange={(e) => { pickRoom(e.target.value); }}>
            {live.rooms.map((r) => <option key={r.key} value={r.key}>{t("Room: {room}", { room: r.label })}</option>)}
          </Select>
          <Select aria-label={t("Sensor")} className="w-auto py-1.5 font-semibold" value={live.unitId} onChange={(e) => { patch({ unitId: e.target.value }); }}>
            {(room?.units ?? []).map((u) => <option key={u.id} value={u.id}>{t("Sensor: {name}", { name: u.name })}</option>)}
          </Select>
          {/* the temperature card says the setpoint is on the unit's control: the way there, next to the AC it names (UI/UX loop R82) */}
          {live.unitId && <TextLink className="inline-flex min-h-6 items-center gap-1" href={`/customer/units/${live.unitId}`}>{t("Open {name}’s control", { name: live.unitName })} <Icon name="arrowRight" /></TextLink>}
        </div>
        <span className="flex items-center gap-2"><b>{t("Updated {time}", { time: live.updated })}</b><ConnBadge s={live.connection} /><Btn size="sm" variant="ghost" onClick={() => { router.refresh(); }}><Icon name="refresh" />{t("Refresh")}</Btn></span>
      </div>
      <div className="grid-fluid" style={{ ["--min" as string]: "210px" }}>
        {live.cards.map((m) => (
          <Plain card key={m.metric} type="button" aria-pressed={live.metrics.includes(m.metric)} onClick={() => { press(m.metric); }}
            className={cx("flex min-w-0 flex-col gap-1 rounded-2xl border bg-surface p-4 text-left", live.metrics.includes(m.metric) ? "border-primary ring-1 ring-primary" : "border-line hover:border-primary/50")}>
            <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">{m.label}<Badge tone={m.feed.tone} icon={m.feed.icon}>{m.feed.text}</Badge></span>
            <span className="text-[28px] font-bold leading-9">{m.value ?? "—"}{m.value !== null && <span className="ml-1 text-sm font-medium text-muted-foreground">{m.unit}</span>}</span>
            {/* no current reading: the feed badge above already says Unavailable / Unknown; a second "Not measured" said it again, wrongly for a stale reading */}
            {m.status && <span><Badge tone={m.status.tone} icon={m.status.icon}>{m.status.text}</Badge></span>}
            <span className="text-[11px] text-muted-foreground">{m.sub}</span>
            <span className={cx("text-xs font-semibold", m.warn && "text-warn")}>{m.advice}</span>
          </Plain>
        ))}
      </div>
      <Card><div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]"><b>{live.allergen.title}</b><Badge tone={live.allergen.badge.tone} icon={live.allergen.badge.icon}>{live.allergen.badge.text}</Badge><span className="text-xs text-muted-foreground">{live.allergen.text}</span></div></Card>
      {live.clean && <Banner tone="warn" action={<LinkButton size="sm" href="/customer/maintenance">{t("Maintenance")}</LinkButton>}>{live.clean}</Banner>}
      <Banner tone={live.strip.tone} action={<span className="flex flex-wrap items-center gap-2"><Btn size="sm" variant={live.strip.tone === "warn" ? "primary" : "secondary"} disabled={!live.spaceId} onClick={() => { setOpen(true); }}>{t("Log ventilation")}</Btn>{!live.spaceId && <span className="text-[11px] text-muted-foreground">{t("Logs belong to a room — this unit is not in one")}</span>}</span>}>
        <b>{live.strip.title}</b><div className="text-xs text-muted-foreground">{live.strip.text}{!live.spaceId && ` ${t("Ventilation logs belong to a room — HQ sets up the rooms, so ask HQ to place this unit in one.")}`}</div>
      </Banner>
      <Card title={c.title} sub={c.sub} action={<div className="flex flex-wrap gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("Metrics in the chart")}>
          <Plain type="button" aria-pressed={allOn} onClick={pressAll}
            className={cx("rounded-control border px-3 py-1.5 text-xs font-semibold", allOn ? "border-primary bg-primary-soft text-primary" : "border-line text-muted-foreground hover:bg-surface2")}>
            {t("All")}
          </Plain>
          {airMetrics.map((k) => {
            const isOn = live.metrics.includes(k);
            return (
              <Plain key={k} type="button" aria-pressed={isOn} onClick={() => { press(k); }}
                className={cx("rounded-control border px-3 py-1.5 text-xs font-semibold", isOn ? "border-primary bg-primary-soft text-primary" : "border-line text-muted-foreground hover:bg-surface2")}>
                {t(entryOf(metricInfo, k).tab)}
              </Plain>
            );
          })}
        </div>
        <Tabs value={live.period} onChange={(p) => { patch({ period: p }); }} tabs={airPeriods.map((p) => ({ id: p, label: t(p) }))} />
        <Tabs value={view} onChange={setView} tabs={[{ id: "chart", label: t("Chart") }, { id: "table", label: t("Table") }]} />
      </div>}>
        {view === "chart" && shown.length > 0 ? (
            <div className="flex flex-col gap-4">
              {groups.map((g) => (
                <div key={g.map((l) => l.metric).join(",")}>
                  {stacked && g.map((l) => <div key={l.metric} className="mb-1 text-xs font-semibold">{l.name} ({l.unit})</div>)}
                  <LineChart series={g.map((l) => ({ name: l.name, unit: l.unit, points: l.points, axis: l.axis, ...(l.guide !== null && { threshold: l.guide }), format: (v: number) => airNumber(l.metric, v) }))}
                    times={c.times} shadeGaps height={stacked ? 160 : 300} labels={c.labels} />
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    {!stacked && g.length === 1 && g.map((l) => <span key={l.metric} className="text-primary">— {l.name} ({l.unit})</span>)}
                    {g.map((l) => l.guide !== null && <span key={`g${l.metric}`} className="text-crit">- - {l.guide} {l.unit} {t(l.metric === "co2" ? "ventilation guide" : "cleaning guide")}</span>)}
                  </div>
                </div>
              ))}
              {c.gaps && <div className="flex flex-wrap gap-x-4 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-muted-foreground" />{t("No data (gap, not joined)")}</span></div>}
            </div>
          ) : null}
        {view === "table" ? live.tables.filter((tb) => shown.some((l) => l.metric === tb.metric)).map((tb) => (
            // the table scrolls on its own: it takes the focus so a keyboard can scroll it, named as the chart is (axe
            // scrollable-region-focusable, IR607)
            <div key={tb.metric} className="max-h-[420px] overflow-y-auto" tabIndex={0} role="region" aria-label={shown.length > 1 ? `${c.title} · ${tb.label}` : c.title}>
              <DataTable rows={tb.rows} rowKey={(r) => r.key} cols={[
                { key: "t", label: t("Time"), render: (r) => r.time },
                { key: "v", label: `${tb.label} (${tb.unit})`, render: (r) => (r.gap ? <span className="text-muted-foreground">{r.value}</span> : r.value) },
                { key: "n", label: t("Readings"), render: (r) => <span className="text-xs text-muted-foreground">{r.note}</span> },
              ]} />
            </div>
          )) : null}
        {c.series.filter((l) => l.hasSensor && !l.valid).map((l) => <p key={`n${l.metric}`} className="text-[13px] text-muted-foreground">{noValid(l)}</p>)}
        {c.series.filter((l) => !l.hasSensor).map((l) => <p key={`s${l.metric}`} className="text-[13px] text-muted-foreground">{t("{unit} has no {metric} sensor — nothing to chart.", { unit: live.unitName, metric: l.name })}</p>)}
      </Card>
      <Card title={t("Ventilation history")} sub={live.history ? `${live.path} · ${byCount(live.history.total, { one: t("{n} log", { n: 1 }), many: t("{n} logs", { n: live.history.total }) })} · ${t("manual records, nothing sent to the AC or to HQ")}` : live.path}>
        {live.history?.rows.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No ventilation logged in this room yet.")}</p> : null}
        {live.history?.rows.map((l) => (
            <div key={l.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-2 text-[13px] last:border-0">
              <span>{l.text} <span className="text-xs text-muted-foreground">· {l.co2}</span></span><span className="text-xs text-muted-foreground">{l.when} · {l.by}</span>
            </div>
          ))}
        {live.history ? null : <p className="text-[13px] text-muted-foreground">{t("Ventilation logs belong to a room — {unit} is not in one.", { unit: live.unitName })}</p>}
        {live.history && live.history.total > live.history.rows.length && <p className="mt-1 text-xs text-muted-foreground">{t("Showing the latest {n}.", { n: live.history.rows.length })}</p>}
      </Card>
      {open && live.spaceId && <LogModal spaceId={live.spaceId} unitId={live.unitId} path={live.path} co2Now={live.co2Now} onClose={() => { setOpen(false); }} />}
    </Page>
  );
}

/** Log ventilation (Figma Client 05c): room, method, duration and the current CO2 the record keeps (co2AtLog). */
function LogModal({ spaceId, unitId, path, co2Now, onClose }: Readonly<{ spaceId: string; unitId: string; path: string; co2Now: string | null; onClose: () => void }>) {
  const t = useT();
  const [pending, run] = useAction();
  const [method, setMethod] = useState<VentMethod>("window_opened");
  const [minutes, setMinutes] = useState(15);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = () => {
    run(() => logVentilation({ spaceId, unitId, method, durationMinutes: minutes }),
      (v) => (v.co2AtLog ? t("Ventilation logged · CO2 {value} ppm recorded", { value: airNumber("co2", v.co2AtLog.value) }) : t("Ventilation logged · no current CO2 reading recorded")), onClose,
      (f) => { setErrors(f.fieldErrors); });
  }; // VALIDATION keeps the modal and the input
  return (
    <Modal open title={t("Log ventilation")} onClose={onClose} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t("Save log")}</Btn></>}>
      <SummaryList items={[
        [t("Room"), path],
        [t("Method"), <Field key="m" label={t("Method")} className="[&>span:first-child]:sr-only" error={errors.method && t("Choose a method")}><Select className="w-auto self-start py-1" value={method} onChange={(e) => { setMethod(oneOf(ventMethods.map((m) => m.id), e.target.value, method)); }}>{ventMethods.map((m) => <option key={m.id} value={m.id}>{t(m.label)}</option>)}</Select></Field>],
        [t("Duration"), <Field key="d" label={t("Duration")} className="[&>span:first-child]:sr-only" error={errors.durationMinutes && t("1–240 minutes")}><Select className="w-auto self-start py-1" value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); }}>{ventDurations.map((n) => <option key={n} value={n}>{t("{n} min", { n })}</option>)}</Select></Field>],
        [t("Current CO2"), co2Now ?? t("Not measured — the log keeps no CO2 value")],
      ]} />
      <p className="text-xs text-muted-foreground">{t("Saved to this room’s ventilation log with your name and time. Nothing is sent to the AC or to HQ — keep watching the chart to see whether CO2 drops.")}</p>
    </Modal>
  );
}
