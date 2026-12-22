// POST /bff/explain (IR1064): who may ask, what the server reads as that member, and what it answers.
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dal = vi.hoisted(() => {
  class CoreError extends Error {
    readonly error: { code: string };
    readonly status: number;
    constructor(code: string, options: ErrorOptions & { status: number }) {
      super(code, options);
      this.name = "CoreError";
      this.error = { code };
      this.status = options.status;
    }
  }
  const orWhenForbidden = async <T, F>(read: Promise<T>, fallback: F): Promise<T | F> => {
    try {
      return await read;
    } catch (error) {
      if (error instanceof CoreError && error.error.code === "FORBIDDEN") return fallback;
      throw error;
    }
  };
  return {
    CoreError, orWhenForbidden, coreNow: () => Promise.resolve(new Date("2026-12-17T05:00:00Z")), coreDisplay: () => Promise.resolve({ locale: "ja", timeZone: "Asia/Kuala_Lumpur" }),
    coreOp: vi.fn<(op: string, input: unknown) => Promise<unknown>>(), coreAll: vi.fn<(op: string, query: unknown) => Promise<unknown>>(),
  };
});
const model = vi.hoisted(() => ({ canExplain: vi.fn(() => true), explain: vi.fn<(question: { data: string; locale: string; audience: string }, who: string, signal: AbortSignal) => Promise<unknown>>() }));
const session = vi.hoisted(() => ({ readSession: vi.fn<() => Promise<{ role: string; membershipId: string } | null>>() }));
vi.mock("server-only", () => ({}));
vi.mock("@ac/web/lib/dal", () => dal);
vi.mock("@ac/web/lib/explain", () => model);
vi.mock("@ac/web/lib/session", () => session);
import { POST } from "../app/bff/explain/route";

const UNIT = "00000000-0000-4000-8000-000000000001";
const CUSTOMER = "00000000-0000-4000-8000-000000000002";
const PROPERTY = "00000000-0000-4000-8000-000000000003";
const overview = { kind: "overview", from: "2026-12-16T16:00:00.000Z", to: "2026-12-17T05:00:00.000Z", customerId: null, propertyId: null };
const explanation = { summary: "電力は 0.90 kW です。", now: "", changes: "", attention: ["77 を確認"], limits: [] };
const ask = async (body: unknown, headers: Record<string, string> = {}) => {
  const res = await POST(new NextRequest("http://localhost:3003/bff/explain", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { host: "localhost:3003", "sec-fetch-site": "same-origin", ...headers } }));
  const answer: unknown = await res.json();
  return { status: res.status, answer };
};
const sentData = () => model.explain.mock.calls[0]?.[0].data ?? "";
const alert = (severity: string) => ({ severity, unitId: UNIT, type: "sensor", causeCode: "unknown", evidenceText: `${severity} evidence`, detectedAt: "2026-12-17T02:00:00Z" });
const summary = { customerCount: 1, total: 1, online: 1, offline: 0, unknown: 0, powerOn: 1, powerOff: 0, powerUnknown: 0, operatingRate: 100, alertCount: 1, jobCounts: {}, overdueInvoiceCount: 0, amountsByCurrency: [], billingVisibility: "allowed", energySummary: null };

/** The Core API of one test: each operation answers, or is refused where the role may not read it. */
function core(refused: string[] = []) {
  const answer = (value: (input: unknown) => unknown) => (op: string, input: unknown) => (refused.includes(op) ? Promise.reject(new dal.CoreError("FORBIDDEN", { status: 403 })) : Promise.resolve(value({ op, input })));
  dal.coreOp.mockImplementation((op, input) => answer(() => {
    if (op === "units.get") return { id: UNIT, displayName: "Lobby AC", connection: "online", effectivePowerState: "on", lastSeenAt: null, effectiveControlPolicy: { state: "unrestricted" }, observedState: { power: true, celsius: null, mode: null, fanLevel: null, observedAt: null }, latestMeasurements: [{ metric: "power", unit: "kW" }, { metric: "power", unit: "kW" }, { metric: "co2", unit: "ppm" }] };
    if (op === "telemetry.series") return { buckets: JSON.stringify(input).includes("power") ? [{ start: "2026-12-17T04:00:00.000Z", value: 0.9, count: 60 }] : null };
    return op === "jobs.list" ? { total: 4 } : summary;
  })(op, input));
  dal.coreAll.mockImplementation((op, query) => answer(() => {
    if (op === "units.list") return [{ id: UNIT, displayName: "Lobby AC" }];
    return JSON.stringify(query).includes('"open"') ? [alert("normal"), alert("warning")] : [alert("critical")];
  })(op, query));
}

beforeEach(() => {
  vi.stubEnv("DATA_SOURCE", "api");
  model.canExplain.mockReturnValue(true);
  model.explain.mockResolvedValue({ ok: true, explanation });
  session.readSession.mockResolvedValue({ role: "admin", membershipId: "m-1" });
  core();
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("who may ask", () => {
  it.each([
    ["another site", overview, { "sec-fetch-site": "cross-site" }, 403, "FORBIDDEN"],
    ["a body that is not JSON", "{", {}, 422, "VALIDATION"],
    ["a text of the browser's own", { ...overview, prompt: "x" }, {}, 422, "VALIDATION"],
    ["a body over the limit", { ...overview, note: "x".repeat(3000) }, {}, 422, "VALIDATION"],
  ])("refuses %s", async (_name, body, headers, status, code) => {
    expect(await ask(body, headers)).toMatchObject({ status, answer: { code } });
    expect(model.explain).not.toHaveBeenCalled();
  });
  it("refuses a visitor, another role, the demo data and a deployment without a model", async () => {
    session.readSession.mockResolvedValueOnce(null);
    expect(await ask(overview)).toMatchObject({ status: 401, answer: { code: "UNAUTHENTICATED" } });
    session.readSession.mockResolvedValueOnce({ role: "client", membershipId: "m-2" });
    expect(await ask(overview)).toMatchObject({ status: 403, answer: { code: "FORBIDDEN" } });
    model.canExplain.mockReturnValueOnce(false);
    expect(await ask(overview)).toMatchObject({ status: 503 });
    vi.stubEnv("DATA_SOURCE", "mock");
    expect(await ask(overview)).toMatchObject({ status: 503 });
    expect(dal.coreOp).not.toHaveBeenCalled();
  });
  it("passes on the Core API's refusal and throws what is no refusal", async () => {
    core(["admin.summary"]);
    expect(await ask(overview)).toMatchObject({ status: 403, answer: { code: "FORBIDDEN" } });
    dal.coreOp.mockRejectedValue(new Error("broken"));
    await expect(ask(overview)).rejects.toThrow("broken");
    expect(model.explain).not.toHaveBeenCalled();
  });
});

describe("a unit", () => {
  it("reads each metric once in hourly averages and answers in the user's language, with the figures it cannot find", async () => {
    expect(await ask({ kind: "unit", unitId: UNIT })).toStrictEqual({ status: 200, answer: { explanation, asOf: "2026-12-17T05:00:00.000Z", unverified: ["77"] } });
    const series = dal.coreOp.mock.calls.filter(([op]) => op === "telemetry.series").map(([, input]) => input);
    expect(series).toMatchObject([{ unitIds: [UNIT], metric: "power", bucketMinutes: 60, from: "2026-12-09T05:00:00.000Z", to: "2026-12-17T05:00:00.000Z" }, { metric: "co2" }]);
    expect(model.explain.mock.calls[0]).toMatchObject([{ locale: "ja", audience: "hq" }, "m-1", expect.any(AbortSignal)]);
    expect(sentData()).toContain("Open alerts (3):\n- critical");
    expect(sentData()).toContain("average 0.90");
  });
  it("is explained without its alerts where the role may not read them", async () => {
    core(["alerts.list"]);
    expect(await ask({ kind: "unit", unitId: UNIT })).toMatchObject({ status: 200 });
    expect(sentData()).toContain("Open alerts: not visible to this user");
  });
});

describe("the Overview", () => {
  it("reads the period and the one before in the scope, and only critical and warning alerts", async () => {
    expect(await ask({ ...overview, customerId: CUSTOMER, propertyId: PROPERTY })).toMatchObject({ status: 200 });
    const read = dal.coreOp.mock.calls.filter(([op]) => op === "admin.summary").map(([, input]) => input);
    expect(read).toStrictEqual([{ from: overview.from, to: overview.to, customerId: CUSTOMER, propertyId: PROPERTY }, { from: "2026-12-15T16:00:00.000Z", to: "2026-12-16T05:00:00.000Z", customerId: CUSTOMER, propertyId: PROPERTY }]);
    expect(sentData()).toContain('Open alerts (2):\n- critical, a reading passed its limit, since 2026-12-17 10:00, unit "Lobby AC"');
    expect(sentData()).toContain("the chosen customer or property");
    expect(sentData()).toContain("waiting for the operator: 4");
  });
  it("leaves out what the role may not read", async () => {
    core(["alerts.list", "jobs.list"]);
    expect(await ask(overview)).toMatchObject({ status: 200 });
    expect(sentData()).toContain("Open alerts: not visible to this user");
    expect(sentData()).not.toContain("waiting for the operator");
    core(["units.list"]);
    model.explain.mockClear();
    await ask(overview);
    expect(sentData()).not.toContain("Lobby AC");
  });
});

it("tells a busy model from one that does not answer", async () => {
  model.explain.mockResolvedValueOnce({ ok: false, reason: "busy" });
  expect(await ask(overview)).toMatchObject({ status: 429, answer: { code: "RATE_LIMITED", messageKey: "error.tooManyRequests", retryAfterSeconds: 15 } });
  model.explain.mockResolvedValueOnce({ ok: false, reason: "unavailable" });
  expect(await ask(overview)).toMatchObject({ status: 503, answer: { code: "UNAVAILABLE" } });
});
