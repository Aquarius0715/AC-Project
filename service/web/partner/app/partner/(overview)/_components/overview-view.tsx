"use client";

import Link from "next/link";
import { Badge, Banner, Card, cx, EmptyState, Kpi, LinkButton, Page, Select, TextLink, UtilizationBar, ScrollX } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { BUCKETS, DAY_END, DAY_START, OVERVIEW_ROWS, type ActionRow } from "@ac/web/lib/partnerOverview";
import type { OverviewLive } from "../_lib/load";
import { Icon } from "@ac/web/components/Icon";
import { byCount } from "@ac/web/lib/i18n";

const badgeTone: Record<ActionRow["kind"], "primary" | "crit" | "warn"> = { offer: "primary", overdue: "crit", review: "primary", unassigned: "primary" };
const hours = Array.from({ length: (DAY_END - DAY_START) / 2 + 1 }, (_, i) => DAY_START + i * 2);

/** The contractor overview (FR-P01, Figma Contractor 01-1…01-4) from the Core API: KPI tiles that open the job list,
the period's progress by status, what needs the company's action, today's timeline, the team's capacity and the
recent job activity. The period (URL from/to) applies to every section, as on the job list. Texts in the user's
display language (IR270); the period and today's timeline are Kuala Lumpur days and hours. */
export function OverviewView({ live }: Readonly<{ live: OverviewLive }>) {
  const t = useT();
  const patch = useUrlPatch();
  const { progress: pr } = live;
  const period = live.period.text;
  const unassigned = live.actions.filter((a) => a.kind === "unassigned").length;
  const isAnyBlock = live.timeline.some((r) => r.blocks.length);
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-muted-foreground">
        <span>{t("Updated {time} · your company’s jobs only", { time: live.updated })}</span>
        <Select aria-label={t("Period")} className="w-auto" value={live.period.value} onChange={(e) => { const [from = "", to = ""] = e.target.value.split("|", 2); patch({ from, to }); }}>
          {live.period.custom && <option value={live.period.value}>{live.period.label}</option>}
          {live.periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </Select>
      </div>
      {/* qualifications ending soon: once over, the technician cannot be assigned (IR902) */}
      {live.expiring && <Banner tone="warn" action={<LinkButton size="sm" href="/partner/team">{t("Team & capacity")} <Icon name="arrowRight" /></LinkButton>}>{live.expiring.text}</Banner>}
      <div className="grid-fluid" style={{ ["--min" as string]: "170px" }}>
        {live.kpis.map((k) => <Kpi key={k.href + k.label} label={k.label} value={k.value} sub={k.sub} href={k.href} link={k.link} tone={k.tone} />)}
      </div>
      <Card title={t("Job progress — {period}", { period })} action={<TextLink href="/partner/jobs">{t("Open all jobs")} <Icon name="arrowRight" /></TextLink>}>
        <p className="mb-2 text-xs text-muted-foreground">{byCount(pr.total, { none: t("No jobs yet — offers from HQ to your company will appear here and in Jobs."), one: t("{n} job · {done} completed ({pct}%) · counts use the same period as the Jobs list", { n: 1, done: pr.counts.completed, pct: pr.completedPct }), many: t("{n} jobs · {done} completed ({pct}%) · counts use the same period as the Jobs list", { n: pr.total, done: pr.counts.completed, pct: pr.completedPct }) })}</p>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface2" role="img" aria-label={t("Jobs by status")}>
          {pr.total > 0 && BUCKETS.map((b) => pr.counts[b.id] > 0 && <div key={b.id} className={cx("h-full", b.tone)} style={{ width: `${String((pr.counts[b.id] / pr.total) * 100)}%` }} title={`${t(b.label)}: ${String(pr.counts[b.id])}`} />)}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {BUCKETS.map((b) => <li key={b.id} className="flex items-center gap-1.5"><span className={cx("inline-block h-2.5 w-2.5 rounded-full", b.tone)} />{t(b.label)} <b className="text-ink">{pr.counts[b.id]}</b></li>)}
        </ul>
      </Card>
      <div className="split">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={t("Needs your action ({n})", { n: live.actions.length })}>
            {live.actions.length === 0 ? <EmptyState title={t("Nothing needs your action")}>{t("Offers, unassigned jobs and reports to review will be listed here.")}</EmptyState> : (
              <ul className="divide-y divide-line">
                {live.actions.map((a) => (
                  <li key={`${a.kind}-${a.href}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <span className="flex min-w-0 items-center gap-3">
                      <Badge tone={badgeTone[a.kind]}>{a.badge}</Badge>
                      <span className="min-w-0"><b className="block truncate text-[13px]">{a.title}</b><span className="block text-xs text-muted-foreground">{a.detail}</span></span>
                    </span>
                    <LinkButton size="sm" href={a.href}>{a.button}</LinkButton>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t("Team capacity — {period}", { period })} action={<TextLink href="/partner/team">{t("Team & capacity")} <Icon name="arrowRight" /></TextLink>}>
            {live.capacity.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No technicians in your company yet.")}</p> : live.capacity.slice(0, OVERVIEW_ROWS).map((c) => (
                <div key={c.id} className="mb-3"><div className="mb-1 flex justify-between text-xs"><b>{c.name}</b><span className="text-muted-foreground">{c.text}</span></div><UtilizationBar pct={c.pct} tone={c.pct !== null && c.pct >= 90 ? "warn" : "primary"} label={`${c.name}: ${c.text}`} /></div>
              ))}
            {live.capacity.length > OVERVIEW_ROWS && <p className="mb-2"><TextLink href="/partner/team">{t("{n} more technicians", { n: live.capacity.length - OVERVIEW_ROWS })} <Icon name="arrowRight" /></TextLink></p>}
            <p className="text-[11px] text-muted-foreground">{t("Utilization = assigned hours ÷ available hours. Undefined hours show “—”.")}</p>
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={live.today.title} action={<TextLink href="/partner/schedule">{t("Open schedule")} <Icon name="arrowRight" /></TextLink>}>
            <ScrollX><div className="min-w-[320px]">
              <div className="grid grid-cols-[104px_1fr] text-[11px] text-muted-foreground"><span /><div className="flex justify-between">{hours.map((h) => <span key={h}>{String(h).padStart(2, "0")}</span>)}</div></div>
              {live.timeline.length === 0 && <p className="py-2 text-[13px] text-muted-foreground">{t("No technicians in your company yet.")}</p>}
              {live.timeline.slice(0, OVERVIEW_ROWS).map((r) => (
                <div key={r.id} className="grid grid-cols-[104px_1fr] items-center border-t border-line py-2 text-xs">
                  <span><b>{r.name}</b><span className="block text-[11px] text-muted-foreground">{r.sub}</span></span>
                  <div className="relative h-8 rounded-lg bg-surface2">
                    {r.blocks.map((b) => <div key={b.text} className="absolute top-1 h-6 truncate rounded bg-primary px-2 text-[11px] leading-6 text-white" style={{ left: `${String(b.left)}%`, width: `${String(b.width)}%` }}>{b.text}</div>)}
                    {r.blocks.length === 0 && <span className="absolute inset-0 grid place-items-center text-[11px] text-muted-foreground">{r.off ? t("Unavailable · {reason}", { reason: r.off }) : t("Free all day")}</span>}
                    {live.today.nowPct > 0 && live.today.nowPct < 100 && <span className="absolute inset-y-0 w-px bg-crit" style={{ left: `${String(live.today.nowPct)}%` }} aria-hidden />}
                  </div>
                </div>
              ))}
            </div></ScrollX>
            {live.timeline.length > OVERVIEW_ROWS && <p className="mt-2"><TextLink href="/partner/schedule">{t("{n} more technicians", { n: live.timeline.length - OVERVIEW_ROWS })} <Icon name="arrowRight" /></TextLink></p>}
            <p className="mt-2 text-[11px] text-muted-foreground">
              {t("Red line = now ({time}).", { time: live.today.now })} {t(isAnyBlock ? "Blue = assigned work windows." : "No assignments today.")}
              {live.otherZone && ` ${t("The timeline is in Kuala Lumpur time (Asia/Kuala_Lumpur).")}`}
            </p>
            {unassigned > 0 && <div className="mt-2"><Banner tone="warn">{t(unassigned === 1 ? "1 accepted job still has no technician — assign it before the delegation period ends." : "{n} accepted jobs still have no technician — assign them before the delegation period ends.", { n: unassigned })}</Banner></div>}
          </Card>
          <Card title={t("Recent activity")} action={<TextLink href="/partner/history">{t("Job history")} <Icon name="arrowRight" /></TextLink>}>
            {live.activity.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No job activity in this period.")}</p> : (
              <ul className="flex flex-col gap-2 text-[13px]">
                {/* the time above its line: beside it, the full date took most of the side column and wrapped every line into four or five (IR895) */}
                {live.activity.map((a) => <li key={a.id} className="flex min-w-0 flex-col"><span className="text-xs text-muted-foreground">{a.time}</span><Link href={a.href} className="hover:text-primary">{a.text}</Link></li>)}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
}
