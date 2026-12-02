import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

describe("portal proxy (IR940)", () => {
  it("sends the page Content-Security-Policy with a nonce, on the request and the response", () => {
    const res = proxy(new NextRequest("http://localhost:3304/"));
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
  });

  it("adds HSTS and upgrades requests behind an HTTPS edge", () => {
    const res = proxy(new NextRequest("http://localhost:3304/", { headers: { "x-forwarded-proto": "https" } }));
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(res.headers.get("Content-Security-Policy")).toContain("upgrade-insecure-requests");
  });
});
