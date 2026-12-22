// POST /bff/explain of the customer app (IR1065): one of the customer's units, or their home page's period and selection.
// The data has no bill, contract or job, and a suspicion about the device or a restriction is only counted (explainData).
import { explainPost, readOpenAlerts, readUnit } from "@ac/web/bff/explain";
import type { ApiPropertyRow } from "@ac/web/lib/assets";
import { periodRange } from "@ac/web/lib/clientEnergy";
import { overviewScope, previousRange, type OverviewUnit } from "@ac/web/lib/customerOverview";
import { coreAll, coreOp } from "@ac/web/lib/dal";
import type { ApiEnergySummary } from "@ac/web/lib/energy";
import { customerAlerts, homeText, unitText } from "@ac/web/lib/explainData";
import { customerExplainSchema, type CustomerExplain } from "@ac/web/lib/explanation";

async function unitData(unitId: string, now: Date, timeZone: string): Promise<string> {
  const [data, all] = await Promise.all([readUnit(unitId, now), readOpenAlerts({ unitId })]);
  const alerts = customerAlerts(all);
  return unitText({ ...data, alerts, timeZone, others: all.length - alerts.length, now: now.toISOString() });
}

/** The same units, period and period before as the page shows (customerOverview), so that both say the same figures. */
async function homeData(x: Extract<CustomerExplain, { kind: "home" }>, now: Date, timeZone: string): Promise<string> {
  const period = periodRange(x.period, now), earlier = previousRange(x.period, period);
  const [every, properties, open] = await Promise.all([coreAll<OverviewUnit>("units.list"), coreAll<ApiPropertyRow>("properties.list"), readOpenAlerts({})]);
  const sel = overviewScope(every, properties, { propertyId: x.propertyId ?? undefined, unitId: x.unitId ?? undefined });
  const units = sel.scope, unitIds = units.map((u) => u.id);
  const energyOf = async (p: { from: string; to: string }) => {
    if (unitIds.length === 0) return { kWh: null, coverage: null };
    const s = await coreOp<ApiEnergySummary>("energy.summary", { unitIds, from: p.from, to: p.to });
    return { kWh: s.totals.kWh, coverage: s.coverage };
  };
  const [energy, before] = await Promise.all([energyOf(period), energyOf(earlier)]);
  const all = open.filter((a) => unitIds.includes(a.unitId)), alerts = customerAlerts(all);
  return homeText({ units, period, earlier, energy, before, alerts, timeZone, isEveryUnit: !sel.propertyId && !sel.unitId, others: all.length - alerts.length, now: now.toISOString() });
}

export const POST = explainPost({
  role: "client", audience: "customer", schema: customerExplainSchema,
  dataOf: (asked, now, timeZone) => (asked.kind === "unit" ? unitData(asked.unitId, now, timeZone) : homeData(asked, now, timeZone)),
});
