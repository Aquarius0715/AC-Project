import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreAll, coreDisplay, CoreError, coreNow, coreOp, corePermissions, corePrincipal, getSession, orAbsent, orWhenForbidden, orWhenRefused } from "@ac/web/lib/dal";
import { SESSION_COOKIE, seal, type Session } from "@ac/web/lib/session";
import { must } from "./must";
import { bodyText } from "./http";
import { z } from "zod";

// the Data Access Layer (Next.js authentication guide) runs on the server: the cookie jar and redirect come from Next
const jar = vi.hoisted(() => ({ get: vi.fn() }));
const asked = vi.hoisted(() => new Headers());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: () => Promise.resolve(jar), headers: () => Promise.resolve(asked) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); } }));

const NOW = Date.parse("2026-09-15T01:00:00Z");
const session: Session = { accessToken: "access-1", refreshToken: "r-1", tenantId: "t-1", membershipId: "m-1", role: "client", expiresAt: NOW / 1000 + 300 };
/** The CoreError a call is refused with (a call that succeeds fails the test). */
const refusal = async (p: Promise<unknown>): Promise<CoreError> => {
  try {
    await p;
  } catch (error: unknown) {
    if (error instanceof CoreError) return error;
    throw error;
  }
  throw new Error("the call succeeded");
};
const reply = (...bodies: [number, unknown][]) => {
  type Call = [string, RequestInit & { headers: Record<string, string> }];
  const f = vi.fn<(...args: Call) => Promise<Response>>(() => {
    const [status, body] = must(bodies.length > 1 ? bodies.shift() : bodies[0]);
    return Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  });
  vi.stubGlobal("fetch", f);
  return f;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  jar.get.mockImplementation((name: string) => (name === SESSION_COOKIE ? { value: seal(session) } : undefined));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("calling the Core API as the signed-in membership (IR222)", () => {
  it("sends the operation's REST route with the token, tenant and membership", async () => {
    vi.stubEnv("CORE_API_URL", "https://gateway:8080");
    const f = reply([200, { data: { id: "u1" } }]);
    expect(await coreOp("units.get", { id: "u1" })).toStrictEqual({ id: "u1" });
    const [url, init] = must(f.mock.calls[0]);
    expect([url, init.method, init.body, init.cache]).toStrictEqual(["https://gateway:8080/v1/units/u1", "GET", undefined, "no-store"]);
    expect(init.headers).toStrictEqual({ Authorization: "Bearer access-1", "X-Tenant-Id": "t-1", "X-Membership-Id": "m-1" }); // no body, no write: no other header
  });

  it("gives the same write of one attempt the same key, so that one whose answer was lost is made once (IR985)", async () => {
    const f = reply([200, { data: { id: "j1" } }]);
    const keys = async (attempt: string | undefined, name: string) => {
      jar.get.mockImplementation((cookie: string) => (cookie === SESSION_COOKIE ? { value: seal(session) } : attempt && { value: attempt }));
      await coreOp("organizations.save", { name, kind: "customer", status: "active" }, { write: true });
      return f.mock.lastCall?.[1].headers["Idempotency-Key"];
    };
    const first = await keys("a-1", "One");
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await keys("a-1", "One")).toBe(first);
    expect(new Set([first, await keys("a-1", "Two"), await keys("a-2", "One"), await keys(undefined, "One"), await keys(undefined, "One")]).size).toBe(5);
  });

  it("marks a write with an idempotency key and the expected version", async () => {
    const f = reply([200, { data: { id: "c1" } }]);
    await coreOp("commands.create", { unitId: "u1", action: { kind: "set_power", power: true }, expectedUnitVersion: 3 }, { write: true, idempotencyKey: "key-1", expectedVersion: 7 });
    const [url, init] = must(f.mock.calls[0]);
    expect([url, init.method, z.object({ unitId: z.string() }).parse(JSON.parse(bodyText(init))).unitId]).toStrictEqual(["http://localhost:8080/v1/commands", "POST", "u1"]);
    expect(init.headers).toMatchObject({ "Content-Type": "application/json", "Idempotency-Key": "key-1", "X-Expected-Version": "7" });
    await coreOp("commands.create", { unitId: "u1", action: { kind: "set_power", power: true }, expectedUnitVersion: 3 }, { write: true });
    expect(f.mock.calls[1]?.[1].headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/); // a fresh key per intent when none is given
  });

  it("turns a refusal into a CoreError with the API's DomainError, and an unreadable one into UNAVAILABLE", async () => {
    const refused = { code: "VALIDATION", messageKey: "error.invalid", fieldErrors: { action: "error.unsupportedAction" }, correlationId: "c-1", retryAfterSeconds: null };
    reply([422, refused]);
    const e = await refusal(coreOp("units.get", { id: "u1" }));
    expect([e instanceof CoreError, e.status, e.error, e.message]).toStrictEqual([true, 422, refused, "VALIDATION: error.invalid"]);
    reply([502, "<html>bad gateway</html>"]);
    const unavailable = await refusal(coreOp("units.get", { id: "u1" }));
    expect(unavailable.error).toMatchObject({ code: "UNAVAILABLE", messageKey: "error.unavailable" });
  });

  it("refuses an operation outside the catalog without calling anything", async () => {
    const f = reply([200, {}]);
    // @ts-expect-error an operation outside the catalog does not type-check either
    const e = await refusal(coreOp("units.teleport", {}));
    expect([e.status, e.error.messageKey, f.mock.calls.length]).toStrictEqual([404, "error.unknownOperation", 0]);
  });

  it("sends a visitor without a valid session to sign-in and back to the page", async () => {
    const f = reply([200, { data: {} }]);
    jar.get.mockReturnValue(undefined);
    await expect(coreOp("units.get", { id: "u1" })).rejects.toThrow(/^NEXT_REDIRECT \/login\?returnTo=$/);
    asked.set("x-pathname", "/customer/alerts");
    asked.set("x-search", "?tab=policies");
    await expect(coreOp("units.get", { id: "u1" })).rejects.toThrow(/^NEXT_REDIRECT \/login\?returnTo=%2Fcustomer%2Falerts%3Ftab%3Dpolicies$/);
    jar.get.mockReturnValue({ value: seal({ ...session, expiresAt: NOW / 1000 }) }); // the proxy's refresh failed
    expect(await getSession()).toBeNull();
    await expect(coreOp("units.get", { id: "u1" })).rejects.toThrow("NEXT_REDIRECT /login");
    expect(f.mock.calls).toHaveLength(0);
  });
});

describe("a session about to end", () => {
  it("is still good when its token only became due for a refresh after the proxy looked at it (IR989)", async () => {
    jar.get.mockReturnValue({ value: seal({ ...session, expiresAt: NOW / 1000 + 1 }) });
    expect(await getSession()).toMatchObject({ accessToken: "access-1" });
  });
});

const page = (n: number, next: string | null) => [200, { data: { items: Array.from({ length: 100 }, (_, i) => n * 100 + i), nextCursor: next } }] as [number, unknown];

describe("reading whole lists (SR14)", () => {
  it("follows nextCursor with the same filters and sort, 100 per page", async () => {
    const f = reply([200, { data: { items: [1, 2], nextCursor: "c2" } }], [200, { data: { items: [3], nextCursor: null } }]);
    expect(await coreAll("units.list", { filters: { propertyId: "p1" }, sort: { field: "createdAt", direction: "asc" } })).toStrictEqual([1, 2, 3]);
    const pages = f.mock.calls.map(([url]) => new URL(url).searchParams);
    expect(pages.map((q) => [q.get("propertyId"), q.get("sort"), q.get("limit"), q.get("cursor")])).toStrictEqual([["p1", "createdAt:asc", "100", null], ["p1", "createdAt:asc", "100", "c2"]]);
  });

  it("stops at the maximum, never past it", async () => {
    const f = reply(page(0, "c1"), page(1, "c2"), page(2, null));
    const all = await coreAll<number>("units.list", {}, 150);
    expect([all.length, all.at(-1), f.mock.calls.length]).toStrictEqual([150, 149, 2]);
  });
});

describe("the session's principal, clock and display settings", () => {
  it("reads session.get for the principal, the permissions and the business clock", async () => {
    reply([200, { data: { userId: "u-1", membershipId: "m-1", organizationId: "o-1", tenantId: "t-1", clientRole: "owner", permissions: ["units.read"] }, meta: { snapshotAt: "2026-09-14T01:00:00Z" } }]);
    expect(await corePrincipal()).toStrictEqual({ userId: "u-1", membershipId: "m-1", organizationId: "o-1", tenantId: "t-1", clientRole: "owner", customerId: null });
    expect([...(await corePermissions())]).toStrictEqual(["units.read"]);
    const now = await coreNow();
    expect(now.toISOString()).toBe("2026-09-14T01:00:00.000Z");
  });

  it("uses the saved language and time zone, and the defaults when they are unknown or unreadable", async () => {
    reply([200, { data: { locale: "ms", timezone: "Asia/Tokyo" } }]);
    expect(await coreDisplay()).toStrictEqual({ locale: "ms", timeZone: "Asia/Tokyo" });
    reply([200, { data: { locale: "jp", timezone: "" } }]);
    expect(await coreDisplay()).toStrictEqual({ locale: "en", timeZone: "Asia/Kuala_Lumpur" });
    reply([503, { code: "UNAVAILABLE", messageKey: "error.unavailable", fieldErrors: {}, correlationId: "", retryAfterSeconds: 1 }]);
    expect(await coreDisplay()).toStrictEqual({ locale: "en", timeZone: "Asia/Kuala_Lumpur" });
  });

  it("shows English before sign-in without asking for preferences (IR790)", async () => {
    const f = reply([200, { data: { locale: "ms", timezone: "Asia/Tokyo" } }]);
    jar.get.mockReturnValue(null);
    expect(await coreDisplay()).toStrictEqual({ locale: "en", timeZone: "Asia/Kuala_Lumpur" });
    expect(f).not.toHaveBeenCalled();
  });
});

/** A Core API refusal with this code, as a read would reject. */
const refused = (code: CoreError["error"]["code"]) => Promise.reject(new CoreError({ code, messageKey: "errors.x", fieldErrors: {}, correlationId: "c-1", retryAfterSeconds: null }, { status: 400 }));
/** What a read wrapped by `wrap` gives: the value, the fallback, or the code it still fails with. */
const outcome = async (wrapped: Promise<unknown>): Promise<unknown> => {
  try {
    return await wrapped;
  } catch (error: unknown) {
    return error instanceof CoreError ? `fails ${error.error.code}` : `fails ${String(error)}`;
  }
};

describe("reads a page can do without", () => {
  it("falls back on a refusal, but not when the Core API is unavailable or slow (orWhenRefused)", async () => {
    expect(await Promise.all([
      outcome(orWhenRefused(Promise.resolve(1), "none")), outcome(orWhenRefused(refused("FORBIDDEN"), "none")), outcome(orWhenRefused(refused("VALIDATION"), "none")),
      outcome(orWhenRefused(refused("UNAVAILABLE"), "none")), outcome(orWhenRefused(refused("TIMEOUT"), "none")), outcome(orWhenRefused(Promise.reject(new Error("boom")), "none")),
    ])).toStrictEqual([1, "none", "none", "fails UNAVAILABLE", "fails TIMEOUT", "fails Error: boom"]);
  });

  it("falls back only when the session may not read it (orWhenForbidden)", async () => {
    expect(await Promise.all([outcome(orWhenForbidden(refused("FORBIDDEN"), [])), outcome(orWhenForbidden(refused("NOT_FOUND"), [])), outcome(orWhenForbidden(Promise.resolve(2), []))]))
      .toStrictEqual([[], "fails NOT_FOUND", 2]);
  });

  it("reads a record the session cannot see as absent, and every other failure as a failure (orAbsent)", async () => {
    expect(await Promise.all([outcome(orAbsent(refused("FORBIDDEN"))), outcome(orAbsent(refused("NOT_FOUND"))), outcome(orAbsent(refused("CONFLICT"))), outcome(orAbsent(Promise.resolve(3)))]))
      .toStrictEqual([null, null, "fails CONFLICT", 3]);
  });
});
