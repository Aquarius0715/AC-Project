// POST /bff/explain of the Admin app (IR1064): one unit, or the Overview of a period and scope. Alerts, waiting requests
// and unit names are in the data only where the role may read them.
import { explainPost, readOpenAlerts, readUnit } from "@ac/web/bff/explain";
import type { AdminSummary } from "@ac/web/lib/adminSummary";
import { coreAll, coreOp, orWhenForbidden } from "@ac/web/lib/dal";
import { overviewText, periodBefore, unitText } from "@ac/web/lib/explainData";
import { hqExplainSchema, type HqExplain } from "@ac/web/lib/explanation";

async function overviewData(x: Extract<HqExplain, { kind: "overview" }>, timeZone: string): Promise<string> {
  const scope = { ...(x.customerId && { customerId: x.customerId }), ...(x.propertyId && { propertyId: x.propertyId }) };
  const period = { from: x.from, to: x.to };
  const [summary, before, all, waiting] = await Promise.all([
    coreOp<AdminSummary>("admin.summary", { ...period, ...scope }),
    coreOp<AdminSummary>("admin.summary", { ...periodBefore(x.from, x.to), ...scope }),
    orWhenForbidden(readOpenAlerts(scope), null),
    orWhenForbidden(coreOp<{ total: number }>("jobs.list", { limit: 1, filters: { status: "requested", proposalPending: false, ...scope } }), null),
  ]);
  const alerts = all === null ? null : all.filter((a) => a.severity !== "normal"); // as the Overview counts them (IR51)
  const units = alerts?.length ? await orWhenForbidden(coreAll<{ id: string; displayName: string }>("units.list", { filters: scope }), []) : [];
  return overviewText({
    summary, before, period, alerts, timeZone, unitNames: new Map(units.map((u) => [u.id, u.displayName])),
    waiting: waiting?.total ?? null, isWholeFleet: !x.customerId && !x.propertyId,
  });
}

async function unitData(unitId: string, now: Date, timeZone: string): Promise<string> {
  const [data, alerts] = await Promise.all([readUnit(unitId, now), orWhenForbidden(readOpenAlerts({ unitId }), null)]);
  return unitText({ ...data, alerts, timeZone, now: now.toISOString() });
}

export const POST = explainPost({
  role: "admin", audience: "hq", schema: hqExplainSchema,
  dataOf: (asked, now, timeZone) => (asked.kind === "unit" ? unitData(asked.unitId, now, timeZone) : overviewData(asked, timeZone)),
});
