// Proxy (Next.js 16 file convention): the portal's page Content-Security-Policy, as the four apps send it (Next.js CSP
// guide, network architecture §6, IR354). The portal has no sign-in and posts no form. /docs and /swagger.json are the
// gateway's answers, relayed with the gateway's own policy (relay.ts), so they are left out (IR940).
import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, HSTS, makeNonce } from "@ac/web/lib/securityHeaders";

export function proxy(req: NextRequest) {
  const isHttps = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const csp = contentSecurityPolicy(makeNonce(), { dev: process.env.NODE_ENV === "development", https: isHttps, formActions: [] });
  const headers = new Headers(req.headers);
  headers.set("Content-Security-Policy", csp); // Next.js reads the nonce from here to put it on its scripts and styles
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  if (isHttps) res.headers.set("Strict-Transport-Security", HSTS);
  return res;
}

// Run on pages only: not on the relayed API documentation, Next.js assets or static files.
export const config = {
  matcher: ["/((?!docs|swagger\\.json|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico|css|js)$).*)"],
};
