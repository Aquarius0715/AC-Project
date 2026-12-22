"use client";

import { hasContent } from "@ac/web/lib/hasContent";
import Link from "next/link";
import { SearchSelect, cx } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { setParams } from "@ac/web/lib/searchParams";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import type { ScopeLists } from "@ac/web/lib/scopeLists";

interface Scope { customerId?: string; propertyId?: string; unitId?: string }
const keep = (q: Scope, extra: Record<string, string> = {}) => {
  const sp = new URLSearchParams([...setParams(q), ...Object.entries(extra)]);
  return sp.size > 0 ? `/admin/jobs?${sp}` : "/admin/jobs";
};

/** The tabs of /admin/jobs with their counts and the tab's create button (Figma 06-1, 283:2); the customer → property →
unit scope is shared, so the tab links keep it (DD-A06 item 5). Texts in the display language (IR290). */
export function JobsTabs({ tab, counts, q, action }: Readonly<{ tab: string; counts: { jobs: number; plans: number; contractors: number }; q: Scope; action?: React.ReactNode }>) {
  const t = useT();
  const tabs = [{ id: "jobs", label: "Jobs", count: counts.jobs }, { id: "plans", label: "Plans", count: counts.plans }, { id: "contractors", label: "Contractors", count: counts.contractors }, { id: "sla", label: "SLA by customer" }, { id: "installations", label: "Installation requests" }];
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line">
      <div role="tablist" className="flex flex-wrap gap-4">
        {tabs.map((x) => <Link key={x.id} role="tab" aria-selected={tab === x.id} href={keep(q, x.id === "jobs" ? {} : { tab: x.id })} className={cx("-mb-px border-b-2 px-1 pb-2 text-[13px] font-semibold", tab === x.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-ink")}>{t(x.label)}{x.count !== undefined && <span className="ml-1.5 rounded bg-surface2 px-1.5 text-[11px]">{x.count}</span>}</Link>)}
      </div>
      {hasContent(action) && <div className="mb-1.5">{action}</div>}
    </div>
  );
}

type Clear = "jobId" | "planId" | "alertId" | "policyId" | "new" | "from";

/** The scope selects; changing one clears the narrower ones and the selection (`clear`: the selected job, plan, alert
or policy, or a new policy's draft). `children` follow the count on the right (the Policies tab's Show disabled). */
export function ScopeBar({ scope, q, text, clear, children }: Readonly<{ scope: ScopeLists; q: Scope; text: string; clear: Clear | Clear[]; children?: React.ReactNode }>) {
  const t = useT();
  const patch = useUrlPatch();
  const cleared = Object.fromEntries((Array.isArray(clear) ? clear : [clear]).map((k) => [k, null]));
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="text-muted-foreground">{t("Scope")}</span>
      <SearchSelect className="w-52" label={t("Customer")} value={q.customerId ?? ""} onChange={(v) => { patch({ customerId: v || null, propertyId: null, unitId: null, ...cleared }); }}
        options={[{ id: "", label: t("Customer: All") }, ...scope.customers.map((c) => ({ id: c.id, label: c.name }))]} />
      <SearchSelect className="w-52" label={t("Property")} value={q.propertyId ?? ""} onChange={(v) => { patch({ propertyId: v || null, unitId: null, ...cleared }); }}
        options={[{ id: "", label: t("Property: All") }, ...scope.properties.map((p) => ({ id: p.id, label: p.name, detail: p.customer }))]} />
      {/* a unit's group is "customer › property": typing a customer or a place finds its units */}
      <SearchSelect className="w-52" label={t("Unit")} value={q.unitId ?? ""} onChange={(v) => { patch({ unitId: v || null, ...cleared }); }}
        options={[{ id: "", label: t("Unit: All") }, ...scope.unitGroups.flatMap((g) => g.units.map((u) => ({ id: u.id, label: u.name, group: g.label })))]} />
      <span className="ml-auto text-xs text-muted-foreground">{text}</span>
      {children}
    </div>
  );
}
