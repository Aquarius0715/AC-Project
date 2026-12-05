import { createCipheriv, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE, cookieKey, cookieOptions, endIdpSession, jwtClaims, loginHintCookieOptions, loginHintFor, loginHintOf, needsRefresh, oidcCookieOptions, oidcConfig, readSession, refresh, roleHome, safeReturnTo, seal, sessionFromTokens, unseal, unsealAs, type Session } from "@ac/web/lib/session";
import { z } from "zod";
import { must } from "./must";
import { bodyText, sentCall } from "./http";
import { without } from "@ac/web/lib/omit";

const SESSION_SECRET_2 = "SESSION_SECRET";
const HTTPS_AC_EXAMPLE_COM = "https://ac.example.com";
const TEST_CLIENT_SECRET = "test-client-secret";
const HTTPS_ID_EXAMPLE_REALMS_AC = "https://id.example/realms/ac";

// the BFF session (backend architecture §5) is server code: next/headers is the request's cookie jar
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn<(name: string, value: string, options: { maxAge?: number }) => void>(), delete: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: () => Promise.resolve(jar) }));

const NOW = Date.parse("2026-09-15T01:00:00Z");
const b64 = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).toBase64({ alphabet: "base64url" });
const token = (claims: Record<string, unknown>) => `${b64({ alg: "RS256" })}.${b64(claims)}.signature`;
const tokenHolder = z.object({ refreshToken: z.string().nullable() });
const claims = { tenant_id: "t-1", membership_id: "m-1", role: "client" };
const session = (over: Partial<Session> = {}): Session => ({ accessToken: token(claims), refreshToken: "r-1", tenantId: "t-1", membershipId: "m-1", role: "client", expiresAt: NOW / 1000 + 300, ...over });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  jar.get.mockReset(); jar.set.mockReset(); jar.delete.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the sealed session cookie (AES-256-GCM, IR333)", () => {
  it("opens what it sealed and refuses anything altered", () => {
    const t = seal({ a: 1, b: "x" });
    expect(unseal(t)).toStrictEqual({ a: 1, b: "x" });
    const [ivPart, bodyPart] = t.split(".", 2);
    const iv = must(ivPart), body = must(bodyPart);
    const flip = (v: string, i: number) => { const b = Uint8Array.fromBase64(v, { alphabet: "base64url" }); b.set([(b.at(i) ?? 0) ^ 1], i); return b.toBase64({ alphabet: "base64url" }); };
    expect([unseal(`${flip(iv, 0)}.${body}`), unseal(`${iv}.${flip(body, 0)}`), unseal(`${iv}.${flip(body, Uint8Array.fromBase64(body, { alphabet: "base64url" }).length - 1)}`),
      unseal(`${iv}.`), unseal(`.${body}`), unseal(iv), unseal(`${t}.x`), unseal(`${iv.slice(2)}.${body}`), unseal(undefined), unseal()])
      .toStrictEqual([null, null, null, null, null, null, null, null, null, null]);
  });

  it("keeps the tokens unreadable to the browser and never repeats a value", () => {
    const s = session();
    const t = seal(s);
    const plain = new TextDecoder("latin1").decode(Uint8Array.fromBase64(must(t.split(".", 2)[1]), { alphabet: "base64url" }));
    expect([plain.includes("accessToken"), plain.includes("r-1"), t.includes(b64(s).slice(0, 16))]).toStrictEqual([false, false, false]);
    expect(seal(s)).not.toBe(t); // a fresh IV each time
    expect(unseal(t)).toStrictEqual(s);
  });

  it("depends on the server's secret", () => {
    vi.stubEnv(SESSION_SECRET_2, "one");
    const t = seal({ a: 1 });
    vi.stubEnv(SESSION_SECRET_2, "two");
    expect(unseal(t)).toBeNull();
    vi.stubEnv(SESSION_SECRET_2, "one");
    expect(unseal(t)).toStrictEqual({ a: 1 });
  });

  it("on https needs a real secret: none, an empty, a short one or the local value seals nothing (IR367, IR430)", () => {
    vi.stubEnv("APP_URL", HTTPS_AC_EXAMPLE_COM);
    for (const v of [undefined, "", "x".repeat(31), "local-dev-session-secret-change-me"]) {
      vi.stubEnv(SESSION_SECRET_2, v);
      expect(() => cookieKey()).toThrow(/SESSION_SECRET/);
      expect(() => seal({ a: 1 })).toThrow(/SESSION_SECRET/);
    }
    vi.stubEnv(SESSION_SECRET_2, "test-".padEnd(32, "s"));
    expect(unseal(seal({ a: 1 }))).toStrictEqual({ a: 1 });
    // a cookie sealed before the secret went missing cannot be opened either: the visitor is signed out
    const t = seal({ a: 1 });
    vi.stubEnv(SESSION_SECRET_2, "");
    expect(unseal(t)).toBeNull();
  });

  it("refuses a correctly sealed body that is not JSON", () => {
    vi.stubEnv(SESSION_SECRET_2, "s");
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", cookieKey(), iv);
    const body = Buffer.concat([c.update("not json", "utf8"), c.final(), c.getAuthTag()]);
    expect(unseal(`${iv.toBase64({ alphabet: "base64url" })}.${body.toBase64({ alphabet: "base64url" })}`)).toBeNull();
  });

  it("refuses a body that is only a tag, and a value sealed with a short tag (IR1020)", () => {
    vi.stubEnv(SESSION_SECRET_2, "s");
    const iv = randomBytes(12);
    const empty = createCipheriv("aes-256-gcm", cookieKey(), iv);
    const tagOnly = Buffer.concat([empty.update("", "utf8"), empty.final(), empty.getAuthTag()]);
    const short = createCipheriv("aes-256-gcm", cookieKey(), iv, { authTagLength: 4 });
    const shortTag = Buffer.concat([short.update(JSON.stringify({ a: 1 }), "utf8"), short.final(), short.getAuthTag()]);
    const cookie = (body: Buffer) => `${iv.toBase64({ alphabet: "base64url" })}.${body.toBase64({ alphabet: "base64url" })}`;
    expect([tagOnly.length, unseal(cookie(tagOnly)), unseal(cookie(shortTag))]).toStrictEqual([16, null, null]);
  });

  it("is httpOnly, lax, 30 minutes, and secure only on https", () => {
    expect(cookieOptions()).toStrictEqual({ httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 1800 });
    vi.stubEnv("APP_URL", HTTPS_AC_EXAMPLE_COM);
    expect(cookieOptions().secure).toBe(true);
  });
});

describe("a session from the identity provider's tokens", () => {
  it("keeps the tenant, membership and role claims, and times the access token from now", () => {
    expect(sessionFromTokens({ access_token: token(claims), refresh_token: "r-2", expires_in: 300 }))
      .toStrictEqual({ accessToken: token(claims), refreshToken: "r-2", tenantId: "t-1", membershipId: "m-1", role: "client", expiresAt: NOW / 1000 + 300 });
    expect(sessionFromTokens({ access_token: token(claims), expires_in: 60 }, "r-old")?.refreshToken).toBe("r-old"); // a refresh without a new token keeps the old one
  });

  it("refuses a token without the claims or with an unknown role", () => {
    const bad = [without(claims, "tenant_id"), { ...claims, membership_id: "" }, without(claims, "role"), { ...claims, role: "superuser" },
      { ...claims, role: "constructor" }, { ...claims, role: "toString" }, { ...claims, role: "__proto__" }, { ...claims, role: 1 }];
    expect(bad.map((c) => sessionFromTokens({ access_token: token(c), expires_in: 300 }))).toStrictEqual(bad.map(() => null));
    expect(sessionFromTokens({ access_token: "not-a-jwt", expires_in: 300 })).toBeNull();
    expect(Object.keys(roleHome)).toStrictEqual(["client", "contractor", "technician", "admin"]);
  });

  it("decodes a payload without trusting it, and nothing from a broken token", () => {
    expect(jwtClaims(token({ sub: "u-1" }))).toStrictEqual({ sub: "u-1" });
    expect([jwtClaims("a"), jwtClaims("a.%%%.c"), jwtClaims("")]).toStrictEqual([{}, {}, {}]);
  });
});

const answer = (status: number, body: unknown) => vi.fn(() => Promise.resolve(Response.json(body, { status, headers: { "Content-Type": "application/json" } })));

describe("refreshing the access token", () => {

  it("is due 30 seconds before the access token expires", () => {
    expect([needsRefresh(session({ expiresAt: NOW / 1000 + 31 })), needsRefresh(session({ expiresAt: NOW / 1000 + 30 })), needsRefresh(session({ expiresAt: NOW / 1000 - 1 }))]).toStrictEqual([false, true, true]);
  });

  it("posts the refresh grant to the internal token endpoint and keeps the same tenant and membership", async () => {
    vi.stubEnv("OIDC_INTERNAL_ISSUER", "https://keycloak:8080/realms/ac");
    vi.stubEnv("OIDC_APP_CLIENT_SECRET", TEST_CLIENT_SECRET);
    const fetch = answer(200, { access_token: token(claims), refresh_token: "r-2", expires_in: 300 });
    vi.stubGlobal("fetch", fetch);
    expect(await refresh(session())).toMatchObject({ refreshToken: "r-2", tenantId: "t-1", membershipId: "m-1", expiresAt: NOW / 1000 + 300 });
    const [url, init] = sentCall(fetch.mock.calls);
    expect(url).toBe("https://keycloak:8080/realms/ac/protocol/openid-connect/token");
    expect(Object.fromEntries(new URLSearchParams(bodyText(init)))).toStrictEqual({ grant_type: "refresh_token", refresh_token: "r-1", client_id: "ac-customer-web", client_secret: TEST_CLIENT_SECRET });
    expect(init.signal).toBeInstanceOf(AbortSignal); // a hung provider must not hold every page request (proxy.ts refreshes there)
  });

  it("gives nothing for another tenant or membership, a refused grant or no refresh token", async () => {
    vi.stubGlobal("fetch", answer(200, { access_token: token({ ...claims, membership_id: "m-2" }), expires_in: 300 }));
    expect(await refresh(session())).toBeNull();
    vi.stubGlobal("fetch", answer(200, { access_token: token({ ...claims, tenant_id: "t-2" }), expires_in: 300 }));
    expect(await refresh(session())).toBeNull();
    vi.stubGlobal("fetch", answer(400, { error: "invalid_grant" }));
    expect(await refresh(session())).toBeNull();
    vi.stubGlobal("fetch", answer(200, { access_token: token(claims), expires_in: "300" })); // expires_in is not a number
    expect(await refresh(session())).toBeNull();
    vi.stubGlobal("fetch", answer(200, { refresh_token: "r-2", expires_in: 300 })); // no access token
    expect(await refresh(session())).toBeNull();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await refresh(session({ refreshToken: null }))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the session when the identity provider does not answer (IR990)", async () => {
    const s = session();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    expect(await refresh(s)).toBe(s);
    vi.stubGlobal("fetch", answer(503, { error: "starting" }));
    expect(await refresh(s)).toBe(s);
  });
});

// IR357: sign-out ends the identity provider's session (backend architecture §6)
describe("ending the identity provider's session", () => {
  it("posts the refresh token with the client's credentials to the internal logout endpoint", async () => {
    vi.stubEnv("OIDC_INTERNAL_ISSUER", "https://keycloak:8080/realms/ac");
    vi.stubEnv("OIDC_APP_CLIENT_SECRET", TEST_CLIENT_SECRET);
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetch);
    expect(await endIdpSession("r-1")).toBe(true);
    const [url, init] = sentCall(fetch.mock.calls);
    expect([url, init.method]).toStrictEqual(["https://keycloak:8080/realms/ac/protocol/openid-connect/logout", "POST"]);
    expect(Object.fromEntries(new URLSearchParams(bodyText(init)))).toStrictEqual({ refresh_token: "r-1", client_id: "ac-customer-web", client_secret: TEST_CLIENT_SECRET });
    expect(init.signal).toBeInstanceOf(AbortSignal); // never waits long for the provider
  });
  it("answers false when the provider refuses or cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ error: "invalid_grant" }, { status: 400 }))));
    expect(await endIdpSession("r-1")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    expect(await endIdpSession("r-1")).toBe(false);
  });
});

describe("reading the session in a route handler", () => {
  it("returns a valid session as it is", async () => {
    const s = session();
    jar.get.mockImplementation((name: string) => (name === SESSION_COOKIE ? { value: seal(s) } : undefined));
    expect(await readSession()).toStrictEqual(s);
    expect([jar.set.mock.calls.length, jar.delete.mock.calls.length]).toStrictEqual([0, 0]);
    expect(SESSION_COOKIE).toBe("ac_session_client"); // one cookie per app: local apps share the host
  });

  it("refreshes an expiring session and rewrites the cookie", async () => {
    jar.get.mockReturnValue({ value: seal(session({ expiresAt: NOW / 1000 + 10 })) });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ access_token: token(claims), refresh_token: "r-2", expires_in: 300 }))));
    expect(await readSession()).toMatchObject({ refreshToken: "r-2", expiresAt: NOW / 1000 + 300 });
    const [name, value, options] = must(jar.set.mock.calls[0]);
    expect([name, unsealAs(value, tokenHolder)?.refreshToken, options.maxAge]).toStrictEqual([SESSION_COOKIE, "r-2", 1800]);
  });

  it("clears the cookie when the refresh fails, and ignores a missing or forged cookie", async () => {
    jar.get.mockReturnValue({ value: seal(session({ expiresAt: NOW / 1000 + 10 })) });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 401 }))));
    expect(await readSession()).toBeNull();
    expect(jar.set).toHaveBeenCalledWith(SESSION_COOKIE, "", expect.objectContaining({ path: "/", maxAge: 0 })); // removed with the attributes it was set with (IR374)
    jar.get.mockReturnValue(undefined);
    expect(await readSession()).toBeNull();
    jar.get.mockReturnValue({ value: `${b64(session())}.forged` });
    expect(await readSession()).toBeNull();
  });
});

describe("the cookie names (IR374)", () => {
  it("carry __Host- / __Secure- on https, so only this host sets them, and are removed with the attributes they were set with", async () => {
    vi.stubEnv("APP_URL", HTTPS_AC_EXAMPLE_COM);
    vi.stubEnv(SESSION_SECRET_2, "test-".padEnd(32, "s"));
    vi.resetModules();
    const https = await import("@ac/web/lib/session");
    expect([https.SESSION_COOKIE, https.OIDC_COOKIE]).toStrictEqual(["__Host-ac_session_client", "__Secure-ac_oidc_client"]);
    // a __Host- cookie must be Secure, on Path=/ and without a Domain; a deletion needs the same
    expect(https.cookieOptions()).toMatchObject({ secure: true, path: "/" });
    expect(https.cookieOptions()).not.toHaveProperty("domain");
    expect(https.clearedCookieOptions()).toMatchObject({ secure: true, path: "/", maxAge: 0 });
    expect(https.oidcCookieOptions()).toMatchObject({ secure: true, path: "/bff/auth", maxAge: 600 });
    vi.unstubAllEnvs();
    vi.resetModules();
    const local = await import("@ac/web/lib/session");
    expect([local.SESSION_COOKIE, local.OIDC_COOKIE, local.clearedCookieOptions().secure]).toStrictEqual(["ac_session_client", "ac_oidc_client", false]);
  });
});

describe("where sign-in returns to", () => {
  it("keeps a same-origin path and refuses absolute, protocol-relative, backslash and control-character forms", () => {
    expect([safeReturnTo("/customer/units/u1?tab=history"), safeReturnTo("/")]).toStrictEqual(["/customer/units/u1?tab=history", "/"]);
    const bad = ["https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil.example", "customer", "/\tevil", "/\nSet-Cookie:x", "/\0", "", null, undefined];
    expect(bad.map((v) => safeReturnTo(v))).toStrictEqual(bad.map(() => null));
  });
});

describe("the identity provider's settings", () => {
  it("defaults to the local realm and reads the deployment's environment", () => {
    expect(oidcConfig()).toMatchObject({ issuer: "http://localhost:8081/realms/ac", internalIssuer: "http://localhost:8081/realms/ac", clientId: "ac-customer-web", appUrl: "http://localhost:3000" });
    vi.stubEnv("OIDC_ISSUER", HTTPS_ID_EXAMPLE_REALMS_AC);
    vi.stubEnv("OIDC_APP_CLIENT_ID", "ac-admin-web");
    expect(oidcConfig()).toMatchObject({ issuer: HTTPS_ID_EXAMPLE_REALMS_AC, internalIssuer: HTTPS_ID_EXAMPLE_REALMS_AC, clientId: "ac-admin-web" });
  });
});

describe("the cookies of a sign-in under way", () => {
  it("are out of reach of scripts, on the sign-in's path only, for 10 minutes and 30 days", () => {
    expect([oidcCookieOptions(), loginHintCookieOptions()]).toStrictEqual([600, 2_592_000].map((maxAge) => { return { httpOnly: true, sameSite: "lax", secure: false, path: "/bff/auth", maxAge }; }));
  });

  it("the hint gives back the token's e-mail address, and nothing from another sealed value", () => {
    expect(loginHintOf(loginHintFor(token({ ...claims, email: "a@example.com" })) ?? undefined)).toBe("a@example.com");
    expect([loginHintOf(seal({ email: "no address" })), loginHintOf(undefined), loginHintFor(token(claims))]).toStrictEqual([null, null, null]);
  });
});

it("refuses a token with an empty tenant or membership", () => {
  const sessions = [{ tenant_id: "" }, { membership_id: "" }].map((over) => sessionFromTokens({ access_token: token({ ...claims, ...over }), expires_in: 300 }));
  expect(sessions).toStrictEqual([null, null]);
});
