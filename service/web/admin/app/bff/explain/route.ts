// POST /bff/explain (IR1064): the AI explanation of one unit or of the Overview, in the user's display language. The
// server reads the data itself through the Core API as the signed-in HQ member, so the API's permissions decide what is
// explained (units.get, telemetry.series and admin.summary; alerts, jobs and unit names only where the role may read
// them), and the browser cannot put its own text before the model. A route and not a Server Action: an answer takes many
// seconds, and the page's other actions would wait for it. Nothing is stored.
import { NextResponse, type NextRequest } from "next/server";
import type { ApiAdminAlert } from "@ac/web/lib/adminAlerts";
import type { AdminSummary } from "@ac/web/lib/adminSummary";
import { coreAll, coreDisplay, coreNow, coreOp, CoreError, orWhenForbidden } from "@ac/web/lib/dal";
import type { DomainError } from "@ac/web/lib/domainError";
import { canExplain, explain } from "@ac/web/lib/explain";
import { overviewText, periodBefore, unitPeriod, unitText, unknownFigures, type Bucket, type Series } from "@ac/web/lib/explainData";
import { explainRequestSchema, type Explained, type ExplainRequest } from "@ac/web/lib/explanation";
import { readCapped } from "@ac/web/bff/readCapped";
import { sameOriginRequest } from "@ac/web/lib/securityHeaders";
import { readSession } from "@ac/web/lib/session";
import type { ApiUnitDetail } from "@ac/web/lib/units";

const MAX_BODY_BYTES = 2048;
const BUSY_SECONDS = 15;

function refuse(status: number, code: string, messageKey: string, retryAfterSeconds: number | null = null) {
  const error: DomainError = { code, messageKey, retryAfterSeconds, fieldErrors: {}, correlationId: crypto.randomUUID() };
  return NextResponse.json(error, { status });
}

async function requestOf(req: NextRequest): Promise<ExplainRequest | null> {
  const raw = await readCapped(req, MAX_BODY_BYTES);
  try {
    return explainRequestSchema.parse(JSON.parse(raw ?? ""));
  } catch {
    return null;
  }
}

/** The open and acknowledged alerts, most severe first; null without alert.read. */
async function openAlerts(filters: { unitId: string } | { customerId?: string; propertyId?: string }): Promise<ApiAdminAlert[] | null> {
  const read = (status: "open" | "acknowledged") => coreAll<ApiAdminAlert>("alerts.list", { filters: { ...filters, status } });
  const both = await orWhenForbidden(Promise.all([read("open"), read("acknowledged")]), null);
  const rank = { critical: 0, warning: 1, normal: 2 };
  return both === null ? null : both.flat().toSorted((a, b) => rank[a.severity] - rank[b.severity]);
}

async function unitData(unitId: string, now: Date, timeZone: string): Promise<string> {
  const unit = await coreOp<ApiUnitDetail>("units.get", { id: unitId });
  const units = new Map(unit.latestMeasurements.map((m) => [m.metric, m.unit]));
  const [alerts, ...series] = await Promise.all([
    openAlerts({ unitId }),
    ...[...units].map(async ([metric, symbol]): Promise<Series> => {
      const r = await coreOp<{ buckets: Bucket[] | null }>("telemetry.series", { ...unitPeriod(now), unitIds: [unitId], metric, bucketMinutes: 60, query: {} });
      return { metric, unit: symbol, buckets: r.buckets ?? [] };
    }),
  ]);
  return unitText({ unit, series, alerts, timeZone, now: now.toISOString() });
}

async function overviewData(x: Extract<ExplainRequest, { kind: "overview" }>, timeZone: string): Promise<string> {
  const scope = { ...(x.customerId && { customerId: x.customerId }), ...(x.propertyId && { propertyId: x.propertyId }) };
  const period = { from: x.from, to: x.to };
  const [summary, before, all, waiting] = await Promise.all([
    coreOp<AdminSummary>("admin.summary", { ...period, ...scope }),
    coreOp<AdminSummary>("admin.summary", { ...periodBefore(x.from, x.to), ...scope }),
    openAlerts(scope),
    orWhenForbidden(coreOp<{ total: number }>("jobs.list", { limit: 1, filters: { status: "requested", proposalPending: false, ...scope } }), null),
  ]);
  const alerts = all === null ? null : all.filter((a) => a.severity !== "normal"); // as the Overview counts them (IR51)
  const units = alerts?.length ? await orWhenForbidden(coreAll<{ id: string; displayName: string }>("units.list", { filters: scope }), []) : [];
  return overviewText({
    summary, before, period, alerts, timeZone, unitNames: new Map(units.map((u) => [u.id, u.displayName])),
    waiting: waiting?.total ?? null, isWholeFleet: !x.customerId && !x.propertyId,
  });
}

export async function POST(req: NextRequest) {
  if (!sameOriginRequest(req.headers)) return refuse(403, "FORBIDDEN", "errors.cross_site_request");
  if (process.env.DATA_SOURCE !== "api" || !canExplain()) return refuse(503, "UNAVAILABLE", "error.unavailable");
  const asked = await requestOf(req);
  if (!asked) return refuse(422, "VALIDATION", "error.validation");
  const session = await readSession();
  if (!session) return refuse(401, "UNAUTHENTICATED", "error.unauthenticated");
  if (session.role !== "admin") return refuse(403, "FORBIDDEN", "error.forbidden");
  try {
    const [now, display] = await Promise.all([coreNow(), coreDisplay()]);
    const data = asked.kind === "unit" ? await unitData(asked.unitId, now, display.timeZone) : await overviewData(asked, display.timeZone);
    const result = await explain(data, display.locale, req.signal);
    if (!result.ok) return result.reason === "busy" ? refuse(429, "RATE_LIMITED", "error.tooManyRequests", BUSY_SECONDS) : refuse(503, "UNAVAILABLE", "error.unavailable");
    const { explanation: e } = result;
    const unverified = unknownFigures([e.summary, e.now, e.changes, ...e.attention, ...e.limits].join("\n"), data);
    return NextResponse.json({ explanation: e, asOf: now.toISOString(), unverified } satisfies Explained, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CoreError) return NextResponse.json(error.error, { status: error.status });
    throw error;
  }
}
