"use client";

import Link from "next/link";
import { Badge, Banner, Card, EmptyState, Kpi, LinkButton, Page, Select, SeverityBadge, Tabs, TextLink, cx, Plain, ScrollX } from "@ac/web/components/ui";
import { OriginBadge } from "@ac/web/components/JobBits";
import { originOf } from "@ac/web/lib/origin";
import { useT } from "@ac/web/components/I18n";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import type { OverviewLive } from "../_lib/load";
import { Icon } from "@ac/web/components/Icon";

/** The technician overview (FR-T01, Figma Technician 01-1…01-5) from the Core API. Texts in the user's display
language; the times come formatted from the loader — today's timeline in Kuala Lumpur hours (IR281). */
export function OverviewView({ live }: Readonly<{ live: OverviewLive }>) {
  const t = useT();
  const patch = useUrlPatch();
  const all = live.tabs.find((x) => x.id === "all")?.count ?? 0;
  const first = live.pending[0]; // the next assignment to accept
  return (
    <Page>
      {/* three figures on one row of a phone, so today's jobs start in the first screen (IR888) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {live.kpis.map((k) => <Kpi key={k.label} label={k.label} value={k.value} sub={k.sub} tone={k.tone} compact />)}
      </div>
      {first && live.pending.length === 1 && (
        <Banner tone="warn" icon="mail" action={<LinkButton size="sm" variant="primary" href={`/technician/jobs/${first.id}`}>{t("Review & accept")}</LinkButton>}>
          <b>{t("New assignment to accept — {job}", { job: `${first.short} · ${first.title} · ${first.slotText}` })}</b>. {t("The visit time was agreed with the client; accept it or say you can’t make it.")}
        </Banner>
      )}
      {first && live.pending.length > 1 && (
        <Banner tone="warn" icon="mail" action={<LinkButton size="sm" variant="primary" href={`/technician/jobs/${first.id}`}>{t("Review the first")}</LinkButton>}>
          <b>{t("{n} new assignments to accept", { n: live.pending.length })}</b> — {live.pending.map((j, k) => <span key={j.id}>{k ? ", " : ""}<Link className="font-semibold underline" href={`/technician/jobs/${j.id}`}>{j.short} · {j.slotText}</Link></span>)}. {t("The visit times were agreed with the client.")}
        </Banner>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* the shared tab strip with count badges, as the other apps' lists use (UI/UX loop R116) */}
        <Tabs value={live.tab} onChange={(id) => { patch({ tab: id === "today" ? null : id }); }} tabs={live.tabs.map((x) => ({ id: x.id, label: x.label, count: x.count }))} />
        <Select aria-label={t("Sort")} className="w-auto" value={live.sort} onChange={(e) => { patch({ sort: e.target.value === "severity" ? null : e.target.value }); }}>{live.sorts.map((s) => <option key={s.id} value={s.id}>{s.text}</option>)}</Select>
      </div>
      <Card title={live.title}>
        {live.rows.length === 0 ? (
          <EmptyState title={t(live.tab === "today" ? "No assigned jobs today" : "No assigned jobs")} action={live.tab === "today" && all ? <Plain touch type="button" className="text-sm font-semibold text-primary" onClick={() => { patch({ tab: "all" }); }}>{t("All assigned ({n})", { n: all })} <Icon name="arrowRight" /></Plain> : undefined}>
            {t("Jobs assigned to you appear here. Past assignments stay in their job history.")}
          </EmptyState>
        ) : (
          <div className="flex flex-col">
            {live.rows.map((j) => (
              <Link key={j.id} href={`/technician/jobs/${j.id}`} className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:border-0 hover:bg-surface2/60">
                <span className="min-w-0"><span className="flex flex-wrap items-center gap-2"><b className="text-[13px]">{j.short} · {j.title}</b>{j.origin && <OriginBadge origin={originOf(j.origin)} />}</span>{j.request && <span className="line-clamp-2 text-xs">“{j.request}”</span>}<span className="block text-xs text-muted-foreground">{j.line}</span></span>
                <span className="flex shrink-0 items-center gap-2"><Badge tone={j.badge.tone}>{j.badge.text}</Badge><span className="text-muted-foreground"><Icon name="chevronRight" /></span></span>
              </Link>
            ))}
          </div>
        )}
      </Card>
      {live.tab === "today" && live.readOnly.map((r) => <Banner key={r.id}>{t("{id} shows read-only until its work window opens {time} — actions are disabled until then.", { id: r.short, time: r.opens ?? "" })}</Banner>)}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={live.day} sub={t("Sort by time")}>
          <ScrollX>
            <div className="relative min-w-[480px]">
              <div className="flex justify-between text-[11px] text-muted-foreground">{live.timeline.hours.map((h) => <span key={h}>{h}</span>)}</div>
              <div className="relative mt-1 h-10 rounded-lg bg-surface2">
                {live.timeline.blocks.map((b) => <div key={b.id} className={cx("absolute top-2 h-6 truncate rounded px-2 text-[11px] leading-6", b.current ? "bg-primary text-white" : "border border-dashed border-primary bg-primary-soft text-primary")} style={{ left: `${String(b.left)}%`, width: `${String(b.width)}%` }}>{b.title}</div>)}
                {live.timeline.nowPct !== null && <span className="absolute inset-y-0 w-0.5 bg-crit" style={{ left: `${String(live.timeline.nowPct)}%` }} />}
              </div>
            </div>
          </ScrollX>
          <div className="mt-2 flex flex-col">
            {live.todayRows.length === 0 && <p className="text-[13px] text-muted-foreground">{t("Nothing scheduled today.")}</p>}
            {live.todayRows.map((j) => <Link key={j.id} href={`/technician/jobs/${j.id}`} className="flex items-center justify-between gap-2 border-t border-line py-2 first:border-0"><span className="min-w-0"><b className="text-[13px]">{j.slotText} · {j.short} · {j.title}</b><span className="block truncate text-[11px] text-muted-foreground">{j.line}</span></span><Badge tone={j.badge.tone}>{j.badge.text}</Badge></Link>)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {t("Red line = now ({time}). Travel time is not planned by the system.", { time: live.timeline.now })}
            {live.otherZone && ` ${t("The timeline is in Kuala Lumpur time (Asia/Kuala_Lumpur).")}`}
          </p>
        </Card>
        <Card title={t("Alerts on my units ({n})", { n: live.alerts.length })} action={live.alerts[0] && <TextLink href={live.alerts[0].href}>{t("All")} <Icon name="arrowRight" /></TextLink>}>
          {live.alerts.length === 0 && <p className="text-[13px] text-muted-foreground">{t("No open alerts on your units.")}</p>}
          {live.alerts.slice(0, 4).map((a) => <Link key={a.id} href={a.href} className="flex items-center justify-between gap-2 border-t border-line py-2 first:border-0"><span className="min-w-0"><b className="text-[13px]">{a.title}</b><span className="block truncate text-xs text-muted-foreground">{a.sub}</span></span><SeverityBadge s={a.severity} /></Link>)}
          <p className="mt-1 text-[11px] text-muted-foreground">{t("Only units in your assignments. Finishing a job does not resolve its alert.")}</p>
        </Card>
        <Card title={t("My reports")}>
          {live.reports.length === 0 && <p className="text-[13px] text-muted-foreground">{t("No drafts, returned or submitted reports.")}</p>}
          {live.reports.map((r) => <Link key={r.id} href={`/technician/jobs/${r.id}`} className="flex items-center justify-between gap-2 border-t border-line py-2 first:border-0"><span className="min-w-0"><b className="text-[13px]">{r.title}</b><span className="block text-xs text-muted-foreground">{r.sub}</span></span><Badge tone={r.badge.tone}>{r.badge.text}</Badge></Link>)}
        </Card>
      </div>
    </Page>
  );
}
