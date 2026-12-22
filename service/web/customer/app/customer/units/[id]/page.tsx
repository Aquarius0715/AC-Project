// /customer/units/[id] (FR-C03): in API mode a Server Component reads the unit, its room, the customer's alert
// policies and the unit's command history (commands.list, IR216) through the DAL; remote control and policy changes are
// Server Actions (actions.ts). The texts follow the user's display language (IR259). The Phase 1A demo keeps the
// fixture unit.
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { apiMode, coreAll, coreDisplay, coreNow, coreOp, corePrincipal, CoreError } from "@ac/web/lib/dal";
import { restrictionFor } from "@ac/web/lib/restrictionLookup";
import { canExplain } from "@ac/web/lib/explain";
import { i18nOf, textOf } from "@ac/web/lib/i18n";
import { conditionText, defaultRuleRows, type ApiAlertPolicy, type ApiDefaultPolicy } from "@ac/web/lib/customerPolicies";
import { unitRowFromApi, type ApiUnit } from "@ac/web/lib/client";
import type { ApiCommand, ApiUnitDetail } from "@ac/web/lib/units";
import { ExplainCard } from "@ac/web/components/ExplainCard";
import { UnitView, type PolicyOption } from "./_components/unit-view";
import { orNull } from "@ac/web/lib/promises";

/** The detail of the unit's active restriction, found as Contracts & payments finds it — the contract with an active
restriction, one of its invoices, restrictions.forInvoice (the customer has no restriction list) — or null (IR583). */
async function restrictionHref(unitId: string): Promise<string | null> {
  const contracts = await coreAll<{ id: string; activeRestrictionIds?: string[] }>("contracts.list", { filters: { unitId } });
  for (const k of contracts) {
    if (!k.activeRestrictionIds?.length) continue;
    const invoices = await coreAll<{ id: string; status: string; dueAt: string }>("invoices.list", { filters: { contractId: k.id } });
    const found = await restrictionFor(invoices, (x) => (k.activeRestrictionIds ?? []).includes(x.id) && x.unitIds.includes(unitId)); // causes first (IR715)
    if (found) return `/customer/payments/${found.invoice.id}?tab=restriction&restrictionId=${found.r.id}`;
  }
  return null;
}

export default async function CustomerUnitPage({ params }: Readonly<PageProps<"/customer/units/[id]">>) {
  const { id } = await params;
  await connection();
  if (!apiMode()) return <UnitView id={id} />;
  let detail: ApiUnitDetail;
  try {
    detail = await coreOp<ApiUnitDetail>("units.get", { id });
  } catch (error) {
    // outside the customer's scope (D01) or not a unit id at all → the not-found page
    if (error instanceof CoreError && (error.error.code === "NOT_FOUND" || error.error.fieldErrors.id)) notFound();
    throw error;
  }
  const [room, alertPolicies, defaultPolicies, history, display, restriction, now, me, prefs] = await Promise.all([
    coreOp<{ items: ApiUnit[] }>("units.list", { limit: 100, filters: detail.spaceId ? { spaceId: detail.spaceId } : { unitIds: [id] } }),
    // every page, as the Alerts screen reads them: a policy attached to this AC past the first 100 still shows
    coreAll<ApiAlertPolicy>("policies.list", { filters: { kind: "alert" } }), coreAll<ApiDefaultPolicy>("policies.list", { filters: { kind: "default_alert" } }),
    coreOp<{ items: ApiCommand[] }>("commands.list", { unitId: id, query: { limit: 20 } }),
    coreDisplay(),
    detail.effectiveControlPolicy.state === "restricted" ? orNull(restrictionHref(id)) : Promise.resolve(null), // a link only, never a failure
    coreNow(), // the scenario's now: a time of another day keeps its date (IR613)
    corePrincipal(),
    orNull(coreOp<{ pinnedUnitIds?: string[] }>("preferences.get", {})), // the pins (IR819)
  ]);
  const i = i18nOf(display), { t } = i;
  const severity: Record<string, string> = { critical: "Critical", warning: "Warning", normal: "Info" };
  const options: PolicyOption[] = alertPolicies
    // in words, as the Alert policies tab says it (IR623): "Room temperature ≥ 30 °C for 10 min → Warning"
    .map((p) => ({ id: p.id, name: p.name, rule: `${conditionText(p, t)} → ${textOf(severity, p.severity, t) ?? p.severity}` }));
  // the default policy's rules on for this customer, as the owner switched them (IR623)
  const defaultPolicy = defaultPolicies.at(0);
  const defaults = defaultPolicy ? { on: defaultRuleRows(defaultPolicy, me.customerId, me.membershipId, i).on, n: defaultPolicy.rules.length } : null;
  // the AI explanation, where the deployment has a model for it (IR1065)
  const explanation = canExplain() ? (
    <ExplainCard key={id} request={{ kind: "unit", unitId: id }} hint={t("The last 24 hours beside the 7 days before, and the open alerts, in plain words.")}
      help={{ href: `/customer/maintenance?new=${id}`, text: t("Request maintenance") }} />
  ) : null;
  return <UnitView id={id} detail={detail} room={room.items.map((item) => unitRowFromApi(item))} policies={options} defaults={defaults} history={history.items} restrictionHref={restriction} nowMs={now.getTime()} me={me.membershipId} pins={prefs?.pinnedUnitIds ?? []} explanation={explanation} />;
}
