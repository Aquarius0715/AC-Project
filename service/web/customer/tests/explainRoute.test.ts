// POST /bff/explain of the customer app (IR1065): what the server reads as the customer, and what it leaves out. The checks
// both apps share are tested with the Admin route.
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dal = vi.hoisted(() => ({
  CoreError: class extends Error { override readonly name = "CoreError"; },
  coreNow: () => Promise.resolve(new Date("2026-12-17T05:00:00Z")), coreDisplay: () => Promise.resolve({ locale: "ja", timeZone: "Asia/Kuala_Lumpur" }),
  coreOp: vi.fn<(op: string, input: unknown) => Promise<unknown>>(), coreAll: vi.fn<(op: string, query?: unknown) => Promise<unknown>>(),
}));
const model = vi.hoisted(() => ({ canExplain: () => true, explain: vi.fn<(question: { data: string; audience: string }, who: string, signal: AbortSignal) => Promise<unknown>>() }));
const session = vi.hoisted(() => ({ readSession: vi.fn<() => Promise<{ role: string; membershipId: string }>>() }));
vi.mock("server-only", () => ({}));
vi.mock("@ac/web/lib/dal", () => dal);
vi.mock("@ac/web/lib/explain", () => model);
vi.mock("@ac/web/lib/session", () => session);
import { POST } from "../app/bff/explain/route";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;
const [LOBBY, BEDROOM, OFFICE, HOME] = [id(1), id(2), id(3), id(4)];
const unit = (unitId: string, displayName: string, propertyId: string) => ({ displayName, propertyId, id: unitId, archived: false, connection: "online", effectivePowerState: "on", lastSeenAt: null, latestMeasurements: [] });
const alert = (unitId: string, type: string, severity: string) => ({ unitId, type, severity, causeCode: "unknown", evidenceText: `${type} evidence`, detectedAt: "2026-12-17T02:00:00Z" });
const home = { kind: "home", period: "today", propertyId: null, unitId: null };
const ask = async (body: unknown) => {
  const res = await POST(new NextRequest("http://localhost:3000/bff/explain", { method: "POST", body: JSON.stringify(body), headers: { host: "localhost:3000", "sec-fetch-site": "same-origin" } }));
  return res.status;
};
const sent = () => model.explain.mock.calls[0]?.[0].data ?? "";
const energyReads = () => dal.coreOp.mock.calls.filter(([op]) => op === "energy.summary").map(([, input]) => input);

beforeEach(() => {
  vi.stubEnv("DATA_SOURCE", "api");
  session.readSession.mockResolvedValue({ role: "client", membershipId: "m-1" });
  model.explain.mockResolvedValue({ ok: true, explanation: { summary: "s", now: "", changes: "", attention: [], limits: [] } });
  dal.coreOp.mockImplementation((op) => {
    if (op === "units.get") return Promise.resolve({ ...unit(LOBBY, "Lobby AC", OFFICE), effectiveControlPolicy: { state: "unrestricted" }, observedState: { power: true, celsius: 24, mode: null, fanLevel: null, observedAt: null }, latestMeasurements: [{ metric: "temperature", unit: "°C" }] });
    return Promise.resolve(op === "telemetry.series" ? { buckets: [{ start: "2026-12-17T04:00:00.000Z", value: 25, count: 60 }] } : { totals: { kWh: 9 }, coverage: 1 });
  });
  dal.coreAll.mockImplementation((op, query) => {
    if (op === "units.list") return Promise.resolve([unit(LOBBY, "Lobby AC", OFFICE), unit(BEDROOM, "Bedroom AC", HOME)]);
    if (op === "properties.list") return Promise.resolve([{ id: OFFICE, name: "Office A", archived: false }, { id: HOME, name: "Home A", archived: false }]);
    return Promise.resolve(JSON.stringify(query).includes('"open"') ? [alert(LOBBY, "maintenance", "normal"), alert(LOBBY, "tamper", "critical"), alert(BEDROOM, "sensor", "warning")] : []);
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("the customer's explanation", () => {
  it("is the customer's only: HQ's session and HQ's page are refused", async () => {
    session.readSession.mockResolvedValueOnce({ role: "admin", membershipId: "m-9" });
    expect(await ask(home)).toBe(403);
    expect(await ask({ kind: "overview", from: "2026-12-16T16:00:00Z", to: "2026-12-17T05:00:00Z", customerId: null, propertyId: null })).toBe(422);
    expect(dal.coreOp).not.toHaveBeenCalled();
  });
  it("reads the home page's units and its energy of today beside the same hours of yesterday, and counts what is HQ's matter", async () => {
    expect(await ask(home)).toBe(200);
    expect(energyReads()).toStrictEqual([
      { unitIds: [BEDROOM, LOBBY], from: "2026-12-16T16:00:00.000Z", to: "2026-12-17T05:00:00.000Z" }, { unitIds: [BEDROOM, LOBBY], from: "2026-12-15T16:00:00.000Z", to: "2026-12-16T05:00:00.000Z" },
    ]);
    expect(sent()).toContain('Open alerts (2):\n- warning, a reading passed its limit, since 2026-12-17 10:00, unit "Bedroom AC"');
    expect(sent()).toContain("not described here: 1");
    expect(sent()).not.toContain("tamper");
    expect(model.explain.mock.calls[0]).toMatchObject([{ audience: "customer" }, "m-1", expect.any(AbortSignal)]);
  });
  it("keeps to the chosen property or unit, and asks for no energy without units", async () => {
    await ask({ ...home, period: "7d", propertyId: HOME });
    expect(energyReads()).toMatchObject([{ unitIds: [BEDROOM], from: "2026-12-10T16:00:00.000Z" }, { unitIds: [BEDROOM], to: "2026-12-10T16:00:00.000Z" }]);
    expect(sent()).toContain("the customer has chosen: 1");
    expect(sent()).not.toContain("Lobby AC");
    dal.coreOp.mockClear();
    dal.coreAll.mockResolvedValue([]);
    expect(await ask(home)).toBe(200);
    expect(energyReads()).toStrictEqual([]);
  });
  it("reads one unit with its own alerts", async () => {
    dal.coreAll.mockResolvedValueOnce([alert(LOBBY, "tamper", "critical")]).mockResolvedValueOnce([]);
    expect(await ask({ kind: "unit", unitId: LOBBY })).toBe(200);
    expect(dal.coreAll).toHaveBeenCalledWith("alerts.list", { filters: { unitId: LOBBY, status: "open" } });
    expect(sent()).toContain("Open alerts: none\nOther open alerts that are not described here: 1");
    expect(sent()).toContain("last 24 hours: average 25.0");
  });
});
