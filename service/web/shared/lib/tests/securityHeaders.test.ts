// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { contentSecurityPolicy, HSTS, makeNonce as makeNonce, originOf, sameOriginRequest } from "@ac/web/lib/securityHeaders";
import { authProxy } from "@ac/web/proxy";
import { STYLE_HASHES } from "@ac/web/lib/styleHashes.gen";
import { must } from "./must";

const LOCALHOST_3000 = "localhost:3000";

// the proxy reads the session module, which is server code
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));

afterEach(() => vi.unstubAllEnvs());

const directives = (csp: string): Record<string, string> => Object.fromEntries(csp.split("; ").map((d) => [d.split(" ", 1)[0] ?? "", d.split(" ").slice(1).join(" ")]));

// IR354: the security headers of network architecture §6, the page CSP as in the Next.js CSP guide
describe("the page Content-Security-Policy", () => {
  it("allows the app's own scripts and styles with the request's nonce only", () => {
    const d = directives(contentSecurityPolicy("abc=", { dev: false, https: false, formActions: ["http://localhost:8081"] }));
    expect(d).toStrictEqual({
      "default-src": "'self'", "script-src": "'self' 'nonce-abc=' 'strict-dynamic'", "style-src": `'self' 'nonce-abc=' ${STYLE_HASHES.join(" ")}`, "style-src-attr": "'unsafe-inline'",
      "img-src": "'self' blob: data:", "font-src": "'self'", "connect-src": "'self'", "object-src": "'none'", "base-uri": "'self'",
      "form-action": "'self' http://localhost:8081", "frame-ancestors": "'none'",
    });
  });
  it("adds what next dev needs, and upgrades requests over HTTPS", () => {
    const development = directives(contentSecurityPolicy("n", { dev: true, https: false, formActions: [] }));
    expect([development["script-src"], development["style-src"], development["form-action"]]).toStrictEqual(["'self' 'nonce-n' 'strict-dynamic' 'unsafe-eval'", "'self' 'unsafe-inline'", "'self'"]);
    expect(contentSecurityPolicy("n", { dev: false, https: true, formActions: [] }).endsWith("; upgrade-insecure-requests")).toBe(true);
  });
  it("lets the map style's origin serve images and fetches, and MapLibre run its worker from the app (DEC-109, IR824)", () => {
    const d = directives(contentSecurityPolicy("n", { dev: false, https: false, formActions: [], mapOrigins: ["https://tiles.openfreemap.org"] }));
    expect([d["img-src"], d["connect-src"], d["worker-src"]]).toStrictEqual(["'self' blob: data: https://tiles.openfreemap.org", "'self' https://tiles.openfreemap.org", "'self'"]);
    expect(directives(contentSecurityPolicy("n", { dev: false, https: false, formActions: [], mapOrigins: [] }))["worker-src"]).toBeUndefined();
  });
  it("makes a fresh nonce each time and reads origins", () => {
    const [a, b] = [makeNonce(), makeNonce()];
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect([originOf("https://id.example.com/realms/ac"), originOf("not a url")]).toStrictEqual(["https://id.example.com", null]);
  });
});

const cspOf = (h: Headers) => h.get("content-security-policy") ?? "";

describe("the proxy's security headers", () => {
  it("sends the CSP on every page, with the nonce also on the request Next.js renders", async () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("OIDC_ISSUER", "https://id.example.com/realms/ac");
    const res = await authProxy(new NextRequest("http://localhost:3000/customer"), "client");
    const csp = cspOf(res.headers);
    const nonce = must((/'nonce-([^']+)'/.exec(csp))?.[1]);
    expect(nonce).toBeTruthy();
    expect(directives(csp)["form-action"]).toBe("'self' https://id.example.com");
    // NextResponse.next({ request: { headers } }) forwards the request headers as x-middleware-request-*
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(res.headers.get("strict-transport-security")).toBeNull(); // plain HTTP
    const again = await authProxy(new NextRequest("http://localhost:3000/customer"), "client");
    expect(cspOf(again.headers)).not.toBe(csp); // a fresh nonce per request
  });
  // the request reaches the app over plain HTTP from the TLS edge: x-forwarded-proto says the browser used HTTPS
  it("adds HSTS behind an HTTPS edge, in API mode too, and redirects a signed-out user", async () => {
    vi.stubEnv("DATA_SOURCE", "api");
    const req = new NextRequest("http://localhost:3000/settings/preferences", { headers: { "x-forwarded-proto": "https" } });
    const res = await authProxy(req, "client");
    expect(res.status).toBe(307); // no session: to sign-in
    expect(res.headers.get("location")).toContain("/login?returnTo=%2Fsettings%2Fpreferences");
    const open = await authProxy(new NextRequest("http://localhost:3000/login", { headers: { "x-forwarded-proto": "https" } }), "client");
    expect(open.headers.get("strict-transport-security")).toBe(HSTS);
    expect(cspOf(open.headers)).toContain("upgrade-insecure-requests");
  });
  it("sends the app's address alone to its home with a redirect that has no page (IR1029)", async () => {
    const res = await authProxy(new NextRequest("http://localhost:3000/", { headers: { "x-forwarded-proto": "https" } }), "technician");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/technician");
    expect(await res.text()).toBe("");
    expect(res.headers.get("strict-transport-security")).toBe(HSTS);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8"); // Next.js writes the address as the body (IR1030)
  });
  it("sends a plain visit of sign-in on to the identity provider without the page, and keeps the page for a sign-in that came back (IR1030)", async () => {
    vi.stubEnv("DATA_SOURCE", "api");
    const visit = (query: string) => authProxy(new NextRequest(`http://localhost:3000/login${query}`, { headers: { "x-forwarded-proto": "https" } }), "technician");
    const plain = await visit("?returnTo=%2Ftechnician%2Fjobs");
    expect(plain.status).toBe(307);
    expect(plain.headers.get("location")).toBe("http://localhost:3000/bff/auth/login?returnTo=%2Ftechnician%2Fjobs");
    expect(plain.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(plain.headers.get("strict-transport-security")).toBe(HSTS);
    const elsewhere = await visit("?returnTo=%2Fcustomer&reauth=1"); // another role's area: the role home
    expect(elsewhere.headers.get("location")).toBe("http://localhost:3000/bff/auth/login?returnTo=%2Ftechnician&reauth=1");
    for (const query of ["?error=expired", "?signedOut=1"]) {
      const page = await visit(query);
      expect(page.headers.get("location")).toBeNull();
      expect(page.headers.get("x-middleware-next")).toBe("1");
    }
    const signedOut = await authProxy(new NextRequest("http://localhost:3000/technician/jobs?tab=today"), "technician");
    expect(signedOut.headers.get("location")).toBe("http://localhost:3000/login?returnTo=%2Ftechnician%2Fjobs%3Ftab%3Dtoday");
    expect(signedOut.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  });
});

// IR358: the BFF's POST routes take requests from the app's own pages only (CSRF)
const h = (o: Record<string, string>) => new Headers(o);

describe("a same-origin request", () => {
  it("passes from the app's pages and from clients that are not browser pages", () => {
    expect([
      sameOriginRequest(h({ origin: "http://localhost:3000", host: LOCALHOST_3000, "sec-fetch-site": "same-origin" })),
      sameOriginRequest(h({ origin: "https://app.example.com", host: "app.internal:3000", "x-forwarded-host": "app.example.com" })), // behind the edge
      sameOriginRequest(h({ host: LOCALHOST_3000 })), // no Origin: not a browser page
      sameOriginRequest(h({ "sec-fetch-site": "none", host: LOCALHOST_3000 })), // typed in the address bar
    ]).toStrictEqual([true, true, true, true]);
  });
  it("refuses another site, another host or a broken Origin", () => {
    expect([
      sameOriginRequest(h({ "sec-fetch-site": "cross-site", host: LOCALHOST_3000 })),
      sameOriginRequest(h({ "sec-fetch-site": "same-site", origin: "http://localhost:3001", host: LOCALHOST_3000 })), // another app of the same site
      sameOriginRequest(h({ origin: "https://evil.example", host: LOCALHOST_3000 })),
      sameOriginRequest(h({ origin: "null", host: LOCALHOST_3000 })),
    ]).toStrictEqual([false, false, false, false]);
  });
});
