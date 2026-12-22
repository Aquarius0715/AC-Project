"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { Badge, Banner, BarChart, Btn, Card, ConnBadge, Kpi, LineChart, Page, PowerBadge, SeverityBadge, Tabs, TextLink, cx, SearchSelect } from "@ac/web/components/ui";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { byProperty, OVERVIEW_PERIODS, type OverviewPeriod } from "@ac/web/lib/customerOverview";
import { byCount, showClock } from "@ac/web/lib/i18n";
import { useT } from "@ac/web/components/I18n";
import type { OverviewLive } from "../_lib/load";
import { ExplainCard } from "@ac/web/components/ExplainCard";
import { Icon } from "@ac/web/components/Icon";
import { usePins } from "../../_lib/usePins";
import { FindRoom } from "./find-room";

/** Customer overview (FR-C01, DD-C01, Figma Client 01a) from the Core API: the scope and period live in the URL; the
texts and times follow the user's display language and time zone (IR260). */
/** Units a property shows before "Show all" on the overview. */
const UNITS_FIRST = 5;

/** The ACs pinned on their own pages (IR814), first on the Overview with their reading and state; none pinned, no card.
A pin for an AC outside the selection (another property) is not shown here. */
function PinnedUnits({ rows, initial }: Readonly<{ rows: OverviewLive["rows"]; initial: string[] }>) {
  const t = useT();
  const [pins, toggle] = usePins(initial);
  const pinned = pins.flatMap((id) => rows.filter((r) => r.id === id));
  if (pinned.length === 0) return null;
  return (
    <Card title={t("Pinned ACs")} sub={t("Pinned on each AC's page · kept with your account")} className="xl:col-span-2">
      <div className="grid-fluid" style={{ ["--min" as string]: "220px" }}>
        {pinned.map((u) => (
          <div key={u.id} className="flex items-start justify-between gap-2 rounded-xl border border-line p-3">
            <Link href={`/customer/units/${u.id}`} className="min-w-0 hover:opacity-80">
              <div className="truncate font-bold">{u.name}</div>
              <div className="truncate text-[11px] text-muted-foreground">{u.place}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs"><span className="font-bold">{u.temp ?? "—"}{u.temp === null ? "" : " °C"}</span><PowerBadge s={u.state} /><ConnBadge s={u.conn} /></div>
            </Link>
            <Btn size="sm" variant="ghost" aria-label={t("Unpin {name}", { name: u.name })} onClick={() => { toggle(u.id); }}><Icon name="close" /></Btn>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function OverviewView({ live }: Readonly<{ live: OverviewLive }>) {
  const t = useT();
  const router = useRouter();
  const patch = useUrlPatch();
  const c = live.counts;
  const units = (n: number) => t(n === 1 ? "of {n} unit" : "of {n} units", { n });
  const a = live.attention;
  // the values were read when the page rendered: two minutes later they read as stale until a refresh (DD-C01)
  const [staleFor, setStaleFor] = useState<string | null>(null);
  // a property with many units shows its first ones; the rest open on request — the Mock fleet's 19 rows pushed the
  // overview's other cards far down (UI/UX loop R141)
  const [allOf, setAllOf] = useState<string[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => { setStaleFor(live.asOf); }, 120_000);
    return () => { clearTimeout(timer); };
  }, [live.asOf]);
  const isStale = staleFor === live.asOf;
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("Viewing")}</span>
          <SearchSelect label={t("Property")} className="w-56 text-xs font-semibold" value={live.propertyId ?? ""} onChange={(v) => { patch({ propertyId: v || null, unitId: null }); }}
            options={[{ id: "", label: t("Property: All properties") }, ...live.properties.toSorted((x, y) => x.name.localeCompare(y.name)).map((p) => ({ id: p.id, label: t("Property: {name}", { name: p.name }) }))]} />
          <SearchSelect label={t("Unit")} className="w-56 text-xs font-semibold" value={live.unitId ?? ""} onChange={(v) => { patch({ unitId: v || null }); }}
            options={[{ id: "", label: t("Unit: All units ({n})", { n: live.units.length }) }, ...live.units.map((u) => ({ id: u.id, label: t("Unit: {name}", { name: u.name }) }))]} />
          <Tabs value={live.period} onChange={(v: OverviewPeriod) => { patch({ period: v === "today" ? null : v }); }} tabs={OVERVIEW_PERIODS.map((p) => ({ ...p, label: t(p.label) }))} />
          <FindRoom />
        </div>
        <div className="text-right text-xs">
          <div className="flex items-center justify-end gap-2 font-semibold">{t("Updated {time}", { time: showClock(live.asOf, live.display) })} <Badge tone={isStale ? "unknown" : "ok"} icon="live">{t(isStale ? "Stale" : "Live")}</Badge><Btn size="sm" onClick={() => { router.refresh(); }}><Icon name="refresh" />{t("Refresh")}</Btn></div>
          <div className="text-muted-foreground">{live.note}</div>
        </div>
      </div>

      {live.due && ( // something is overdue or restricted: said where the customer first looks (DEC-90, IR610)
        <Banner tone="warn">
          <div className="flex flex-col gap-1">{live.due.map((l) => (
              <div key={l.href} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><span>{l.text}</span><TextLink href={l.href}>{l.link} <Icon name="arrowRight" /></TextLink></div>
            ))}</div>
        </Banner>
      )}
      {/* on a phone the Needs attention tile is the fourth, two screens down: the most severe open alert is said first (IR816) */}
      {a.items[0] && <div className="sm:hidden">
        <Banner tone="warn" action={<TextLink href="/customer/alerts">{t("View alerts")} <Icon name="arrowRight" /></TextLink>}>
          <b>{a.items[0].title}</b> · {a.items[0].where}{a.more + a.items.length > 1 && <> · {t("+{n} more", { n: a.more + a.items.length - 1 })}</>}
        </Banner>
      </div>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        {/* two by two on a phone, compact: the four figures took about 600 px there, and the ACs started at y ≈ 2000 (IR922) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-4">
          <Kpi compact label={t("Running")} badge={<PowerBadge s="running" />} value={c.powerOn} sub={live.propertyName ? t("{units} in {property} · latest observation", { units: units(c.total), property: live.propertyName }) : t("{units} · latest observation", { units: units(c.total) })} href="/customer/properties?powerState=on" link={t("View running units")} />
          <Kpi compact label={t("Stopped")} badge={<PowerBadge s="stopped" />} value={c.powerOff} sub={t("Stopped — confirmed by the device")} href="/customer/properties?powerState=off" link={t("View stopped units")} />
          <Kpi compact label={t("Unknown")} badge={<PowerBadge s="unknown" />} value={c.powerUnknown} sub={t("Offline or missing data — counted here, never as running/normal")} href="/customer/properties?connections=offline" link={t("View unknown units")} />
          <Kpi compact label={t("Needs attention")} badge={<SeverityBadge s="warning" />} value={c.alertCount} tone={c.alertCount ? "warn" : undefined} sub={`${t("Unresolved warnings")}${byCount(a.info.count, { none: "", one: t(" · +{n} reminder & info (not counted)", { n: 1 }), many: t(" · +{n} reminders & info (not counted)", { n: a.info.count }) })}`} href="/customer/alerts" link={t("link::Open alerts")} />
        </div>
        <Card title={t("Energy used")} sub={live.energy?.sub ?? t("No units in this selection")} action={<span className="text-xs text-muted-foreground">kWh</span>}>
          {live.energy ? <>
            <div className="text-[28px] font-bold">{live.energy.total ?? "—"} <span className="text-sm font-medium text-muted-foreground">{live.energy.total === null ? t("no data") : "kWh"}</span></div>
            {live.energy.delta && <div className={live.energy.delta.tone === "ok" ? "mb-2 text-xs font-semibold text-ok" : "mb-2 text-xs font-semibold text-warn"}><Icon name={live.energy.delta.icon} /> {live.energy.delta.text}</div>}
            <BarChart labels={live.energy.labels} series={live.energy.series} names={[t("7 days before"), t("Last 7 days")]} />
            {live.energy.gaps && <p className="mt-1 text-[11px] text-muted-foreground">{t("Days without readings show no bar — not 0 kWh.")}</p>}
          </> : <p className="text-[13px] text-muted-foreground">{t("Choose a property with units.")}</p>}
          <TextLink href="/customer/energy" className="mt-2 inline-block">{t("Energy details & table view")} <Icon name="arrowRight" /></TextLink>
        </Card>
        <Card title={t("Estimated emissions")} sub={live.emissions ? `${live.periodLabel} · ${live.emissions.scope}` : t("No units in this selection")} action={<span className="text-xs text-muted-foreground">kgCO2e</span>}>
          {live.emissions && <>
            <div className="text-[28px] font-bold">{live.emissions.total ?? "—"} <span className="text-sm font-medium text-muted-foreground">{live.emissions.total === null ? t("no data") : "kgCO2e"}</span></div>
            {live.emissions.factor && <p className="text-[11px] text-muted-foreground">{t("Factor {factor}", { factor: live.emissions.factor })}</p>}
            {live.emissions.baseline ? <><p className="mt-2 text-xs">{t("Baseline")} <b>{live.emissions.baseline}</b></p><p className="text-xs">{t("Estimated savings")} <b className="text-ok">{live.emissions.saved}</b></p></>
              : <p className="mt-2 text-xs text-muted-foreground">{t("No comparable baseline for these units — no saving is estimated.")}</p>}
            <p className="mt-2 text-[11px] text-muted-foreground">{t("Estimate only — savings are not a tradable balance.")}</p>
          </>}
          <TextLink href="/customer/energy" className="mt-2 inline-block">{t("Carbon impact")} <Icon name="arrowRight" /></TextLink>
        </Card>
        <Card title={live.air ? t("Air quality · {room}", { room: live.air.room }) : t("Air quality")} action={live.air && <Badge tone={live.air.co2.feed.tone} icon={live.air.co2.feed.icon}>{live.air.co2.feed.text}</Badge>}>
          {live.air ? <>
            <div className="text-[28px] font-bold"><span className="text-xs font-normal text-muted-foreground">CO2 </span>{live.air.co2.value ?? "—"}{live.air.co2.value !== null && <span className="ml-1 text-sm font-medium text-muted-foreground">ppm</span>}</div>
            {live.air.co2.warn && <div className="my-1"><Badge tone="warn" icon="warning">{t("Ventilation recommended")}</Badge></div>}
            <p className="mb-2 text-[11px] text-muted-foreground">{t("{sub} · {unit} sensor · threshold 1000 ppm", { sub: live.air.co2.sub, unit: live.air.unit })}</p>
            {live.air.points.some((p) => p !== null) ? <LineChart points={live.air.points} name="CO2" unit="ppm" times={live.air.times} min={400} max={Math.max(1200, ...live.air.points.filter((p): p is number => p !== null).map((p) => p + 100))} threshold={1000} height={90} />
              : <p className="text-[11px] text-muted-foreground">{t("No CO2 readings in the last 24 h.")}</p>}
            <p className="mt-1 text-xs">PM2.5 <b>{live.air.pm25.value === null ? "—" : `${live.air.pm25.value} µg/m³`}</b> <span className="text-muted-foreground">· {live.air.pm25.advice}</span></p>
          </> : <p className="text-[13px] text-muted-foreground">{t("No units in this selection.")}</p>}
          <TextLink href={live.air ? `/customer/air-quality?unitId=${live.air.id}` : "/customer/air-quality"} className="mt-1 inline-block">{t("Air quality details")} <Icon name="arrowRight" /></TextLink>
        </Card>
      </div>

      {live.explains && (
        <ExplainCard key={[live.period, live.propertyId, live.unitId].join("|")} hint={t("The figures of this page, the open alerts and the period before, in plain words.")}
          request={{ kind: "home", period: live.period, propertyId: live.propertyId, unitId: live.unitId }} help={{ href: "/customer/maintenance", text: t("Request maintenance") }} />
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
        <PinnedUnits rows={live.rows} initial={live.pins} />
        <Card title={live.propertyName ? t("Units in {property}", { property: live.propertyName }) : t("Units in all properties")} sub={t("Latest value per unit — no averaged temperature across rooms")} action={<TextLink href="/customer/properties">{t("View all")} <Icon name="arrowRight" /></TextLink>}>
          <div className="flex flex-col divide-y divide-line">
            <div className="hidden grid-cols-[minmax(0,1fr)_72px_72px_72px_120px_14px] gap-2 pb-2 text-[11px] text-muted-foreground lg:grid">
              <span>{t("Unit · location · observed")}</span><span>{t("Room temp")}</span><span>{t("Humidity")}</span><span>{t("Power now")}</span><span>{t("Status")}</span><span />
            </div>
            {byProperty(live.rows).map((g, gi, groups) => <Fragment key={g.property || "none"}>
              {groups.length > 1 && <h3 className={cx("flex items-baseline gap-2 pb-1 text-xs font-bold text-muted-foreground", gi > 0 ? "pt-4" : "pt-1")}>{g.property || t("Not in a property")}<span className="font-normal">{t(g.rows.length === 1 ? "{n} unit" : "{n} units", { n: g.rows.length })}</span></h3>}
              {(allOf.includes(g.property) ? g.rows : g.rows.slice(0, UNITS_FIRST)).map((u) => (
              <Link key={u.id} href={`/customer/units/${u.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 py-3 hover:bg-surface2/50 lg:grid-cols-[minmax(0,1fr)_72px_72px_72px_120px_14px]">
                <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary"><Icon name="units" /></span><div className="min-w-0"><div className="truncate font-bold">{u.name}</div><div className="truncate text-[11px] text-muted-foreground">{u.place ? `${u.place} · ` : ""}{u.observed}</div></div></div>
                <div className="col-span-2 row-start-2 flex gap-4 text-xs lg:contents">
                  {/* below lg the column headings are hidden, so each reading names itself ("— no data" three times said nothing; UI/UX loop R8) */}
                  {([[u.temp, "°C", "Room temp"], [u.hum, "%", "Humidity"], [u.power, "W", "Power now"]] as const).map(([v, unit, label]) => (
                      <div key={label}><span className="block text-[10px] text-muted-foreground lg:hidden">{t(label)}</span><span className="text-[13px] font-bold">{v ?? "—"}</span> <span className="text-[11px] text-muted-foreground">{v === null ? t("no data") : unit}</span></div>
                    ))}
                </div>
                <div className="col-start-2 row-start-1 flex flex-col items-end gap-1 lg:col-auto lg:row-auto lg:items-start"><PowerBadge s={u.state} /><ConnBadge s={u.conn} /></div>
                <span className="hidden text-muted-foreground lg:block"><Icon name="chevronRight" /></span>
              </Link>
              ))}
              {g.rows.length > UNITS_FIRST && <div className="py-2"><Btn size="sm" variant="ghost" aria-expanded={allOf.includes(g.property)} onClick={() => { setAllOf((x) => (x.includes(g.property) ? x.filter((p) => p !== g.property) : [...x, g.property])); }}>{t(allOf.includes(g.property) ? "Show the first {n}" : "Show all {total}", { n: UNITS_FIRST, total: g.rows.length })}</Btn></div>}
            </Fragment>)}
            {live.rows.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">{t("No units in this selection.")}</p>}
          </div>
        </Card>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t("Needs attention")} action={<span className={c.alertCount ? "font-bold text-warn" : "font-bold text-muted-foreground"}>{c.alertCount}</span>}>
            {a.items.length > 0 ? (
              <ul className="flex flex-col divide-y divide-line">
                {a.items.map((x) => (
                    <li key={x.id}><Link href="/customer/alerts" className="flex items-center justify-between gap-2 py-2.5"><div><div className="font-bold">{x.title}</div><div className="my-1"><SeverityBadge s={x.severity} /></div><div className="text-[11px] text-muted-foreground">{x.where}</div></div><span className="text-muted-foreground"><Icon name="chevronRight" /></span></Link></li>
                  ))}
              </ul>
            ) : <p className="text-xs text-muted-foreground">{t("Nothing needs your attention.")}</p>}
            {a.more > 0 && <p className="text-[11px] text-muted-foreground">{t("+{n} more", { n: a.more })}</p>}
            {a.info.count > 0 && <p className="mt-2 border-t border-line pt-2 text-[11px] text-muted-foreground">{t("Reminders & info ({n}) — {list}", { n: a.info.count, list: a.info.text })}</p>}
            <TextLink href="/customer/alerts" className="mt-1 inline-block">{t("link::Open alerts")} <Icon name="arrowRight" /></TextLink>
          </Card>
          <Card title={t("Automations")} action={<span className="text-xs text-muted-foreground">{t("{on} on · {off} off", { on: live.automations.on, off: live.automations.off })}</span>}>
            {live.automations.items.map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-2 py-2"><div className="min-w-0"><div className="font-bold">{x.name}</div><div className="text-[11px] text-muted-foreground">{x.line}</div></div><Badge tone={x.status.tone} icon={x.status.tone === "ok" ? "live" : undefined}>{x.status.text}</Badge></div>
              ))}
            {live.automations.items.length === 0 && <p className="text-xs text-muted-foreground">{t("No automations for these units.")}</p>}
            <TextLink href="/customer/automations" className="mt-1 inline-block">{t("Manage automations")} <Icon name="arrowRight" /></TextLink>
          </Card>
        </div>
      </div>
    </Page>
  );
}
