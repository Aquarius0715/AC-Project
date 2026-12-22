// POST /bff/explain (IR1064, IR1065), shared by the Admin and the customer app: the AI explanation of one unit or of a home
// page, in the user's display language. The server reads the data itself through the Core API as the signed-in member, so
// the API's permissions decide what is explained, and the browser cannot put its own text before the model. A route and
// not a Server Action: an answer takes many seconds, and the page's other actions would wait for it. Nothing is stored.
import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { coreAll, coreDisplay, coreNow, coreOp, CoreError } from "@ac/web/lib/dal";
import type { DomainError } from "@ac/web/lib/domainError";
import { canExplain, explain, type Audience } from "@ac/web/lib/explain";
import { unitPeriod, unknownFigures, type Bucket, type ExplainAlert, type Series } from "@ac/web/lib/explainData";
import type { Explained } from "@ac/web/lib/explanation";
import { sameOriginRequest } from "@ac/web/lib/securityHeaders";
import { readSession, type Session } from "@ac/web/lib/session";
import type { ApiUnitDetail } from "@ac/web/lib/units";
import { readCapped } from "./readCapped";

const MAX_BODY_BYTES = 2048;
const BUSY_SECONDS = 15;

function refuse(status: number, code: string, messageKey: string, retryAfterSeconds: number | null = null) {
  const error: DomainError = { code, messageKey, retryAfterSeconds, fieldErrors: {}, correlationId: crypto.randomUUID() };
  return NextResponse.json(error, { status });
}

async function askedOf<Asked>(req: NextRequest, schema: z.ZodType<Asked>): Promise<Asked | null> {
  const raw = await readCapped(req, MAX_BODY_BYTES);
  try {
    return schema.parse(JSON.parse(raw ?? ""));
  } catch {
    return null;
  }
}

/** The open and acknowledged alerts of the selection, most severe first. */
export async function readOpenAlerts(filters: { unitId?: string; customerId?: string; propertyId?: string }): Promise<ExplainAlert[]> {
  const both = await Promise.all((["open", "acknowledged"] as const).map((status) => coreAll<ExplainAlert>("alerts.list", { filters: { ...filters, status } })));
  const rank = { critical: 0, warning: 1, normal: 2 };
  return both.flat().toSorted((a, b) => rank[a.severity] - rank[b.severity]);
}

/** A unit and the hourly averages of each of its metrics, for unitText(). */
export async function readUnit(unitId: string, now: Date): Promise<{ unit: ApiUnitDetail; series: Series[] }> {
  const unit = await coreOp<ApiUnitDetail>("units.get", { id: unitId });
  const units = new Map(unit.latestMeasurements.map((m) => [m.metric, m.unit]));
  const series = await Promise.all([...units].map(async ([metric, symbol]): Promise<Series> => {
    const r = await coreOp<{ buckets: Bucket[] | null }>("telemetry.series", { ...unitPeriod(now), unitIds: [unitId], metric, bucketMinutes: 60, query: {} });
    return { metric, unit: symbol, buckets: r.buckets ?? [] };
  }));
  return { unit, series };
}

/** The route of one app: `role` may ask, `schema` is what its browser names, and `dataOf` reads that as the text to explain. */
export const explainPost = <Asked>(app: { role: Session["role"]; audience: Audience; schema: z.ZodType<Asked>; dataOf: (asked: Asked, now: Date, timeZone: string) => Promise<string> }) =>
  async function POST(req: NextRequest): Promise<NextResponse> {
    if (!sameOriginRequest(req.headers)) return refuse(403, "FORBIDDEN", "errors.cross_site_request");
    if (process.env.DATA_SOURCE !== "api" || !canExplain()) return refuse(503, "UNAVAILABLE", "error.unavailable");
    const asked = await askedOf(req, app.schema);
    if (!asked) return refuse(422, "VALIDATION", "error.validation");
    const session = await readSession();
    if (!session) return refuse(401, "UNAUTHENTICATED", "error.unauthenticated");
    if (session.role !== app.role) return refuse(403, "FORBIDDEN", "error.forbidden");
    try {
      const [now, display] = await Promise.all([coreNow(), coreDisplay()]);
      const data = await app.dataOf(asked, now, display.timeZone);
      const result = await explain({ data, locale: display.locale, audience: app.audience }, session.membershipId, req.signal);
      if (!result.ok) return result.reason === "busy" ? refuse(429, "RATE_LIMITED", "error.tooManyRequests", BUSY_SECONDS) : refuse(503, "UNAVAILABLE", "error.unavailable");
      const { explanation: e } = result;
      const unverified = unknownFigures([e.summary, e.now, e.changes, ...e.attention, ...e.limits].join("\n"), data);
      return NextResponse.json({ explanation: e, asOf: now.toISOString(), unverified } satisfies Explained, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof CoreError) return NextResponse.json(error.error, { status: error.status });
      throw error;
    }
  };
