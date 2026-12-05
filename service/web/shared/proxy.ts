// Shared proxy logic (each app's proxy.ts calls authProxy with its role): optimistic auth checks, as the Next.js authentication
// guide recommends — it reads the session (the sealed cookie, or the store record it names) and never calls the Core API; it calls the identity
// provider only to refresh a token that is about to expire. The Core API authorizes every operation (D01); this only keeps signed-out users and the wrong role
// out of the role areas in API mode. The Phase 1A demo (DATA_SOURCE=mock) is unaffected.
import { NextResponse, type NextRequest } from "next/server";
import { clearedCookieOptions, cookieOptions, dropSession, loadSession, needsRefresh, oidcConfigFor, refresh, renewSessionCookie, roleHome, SESSION_COOKIE, type Session } from "@ac/web/lib/session";
import { contentSecurityPolicy, HSTS, makeNonce as makeNonce, originOf } from "@ac/web/lib/securityHeaders";
import { entryOf } from "@ac/web/lib/lookup";
import { mapOrigins } from "@ac/web/lib/mapConfig";
import { isWithin, SHARED_AREAS } from "@ac/web/lib/areas";
import { safeReturnTo, signInStart } from "@ac/web/lib/login";

/** The optimistic check of one role's app: signed-out users go to sign-in, sessions of another role are ignored. Every
page response also carries the Content-Security-Policy with this request's nonce, which Next.js reads from the request
headers to put on its scripts and styles (Next.js CSP guide, network architecture §6, IR354). */
export async function authProxy(req: NextRequest, appRole: Session["role"]) {
  const isHttps = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const nonce = makeNonce();
  const idp = originOf(oidcConfigFor(req.headers.get("host")).issuer); // the identity provider on the address this request came by (IR651)
  const csp = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development", https: isHttps, formActions: idp ? [idp] : [], mapOrigins: appRole === "admin" ? mapOrigins() : [] });
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("x-pathname", req.nextUrl.pathname); // the root layout names the page in the document title (IR490)
  headers.set("x-search", req.nextUrl.search); // with the path: where a sign-in that ended returns to
  headers.set("Content-Security-Policy", csp);
  const secure = (res: NextResponse) => {
    res.headers.set("Content-Security-Policy", csp);
    if (isHttps) res.headers.set("Strict-Transport-Security", HSTS);
    return res;
  };
  // A redirect of the proxy has no page: Next.js writes its address as the body, so the body is said to be that text (IR1030).
  const redirect = (to: string) => {
    const res = NextResponse.redirect(new URL(to, req.nextUrl));
    res.headers.set("Content-Type", "text/plain; charset=utf-8");
    return secure(res);
  };
  // the app's address alone goes to its home with a bare redirect: the page's redirect() would also send an HTML shell (IR1029)
  if (req.nextUrl.pathname === "/") return redirect(entryOf(roleHome, appRole));
  if (process.env.DATA_SOURCE !== "api") return secure(NextResponse.next({ request: { headers } }));
  // a plain visit of sign-in goes on to the identity provider here, as the sign-in page would, without its HTML shell (IR1030)
  if (req.nextUrl.pathname === "/login") {
    const one = (key: string) => req.nextUrl.searchParams.get(key) ?? undefined;
    if (!one("error") && one("signedOut") !== "1") return redirect(signInStart(safeReturnTo(appRole, one("returnTo")), one("reauth") === "1"));
  }
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  let session = await loadSession(cookie); // the sealed cookie, or the stored session it names (IR382)
  if (session && session.role !== appRole) session = null;
  // Server Components cannot write cookies, so an access token about to expire is refreshed here (the identity
  // provider is called only near expiry) and the renewed cookie is forwarded to the page render and the browser.
  let renewed: string | null | undefined;
  if (session && needsRefresh(session)) {
    const next = await refresh(session);
    renewed = next ? await renewSessionCookie(cookie, next) : null;
    if (!renewed) await dropSession(cookie);
    session = renewed ? next : null;
  }
  const pass = () => {
    if (renewed !== undefined) {
      req.cookies.set(SESSION_COOKIE, renewed ?? "");
      headers.set("cookie", req.cookies.toString());
    }
    const res = NextResponse.next({ request: { headers } });
    if (renewed) res.cookies.set(SESSION_COOKIE, renewed, cookieOptions());
    if (renewed === null) res.cookies.set(SESSION_COOKIE, "", clearedCookieOptions());
    return secure(res);
  };
  const path = req.nextUrl.pathname;
  const home = entryOf(roleHome, appRole);
  if ([home, ...SHARED_AREAS].every((area) => !isWithin(path, area))) return pass();
  if (!session) {
    const login = new URL("/login", req.nextUrl);
    login.searchParams.set("returnTo", path + req.nextUrl.search);
    return redirect(login.pathname + login.search);
  }
  return pass();
}

// Run on pages only: not on the BFF routes, Next.js assets or static files.
export const config = {
  matcher: ["/((?!bff|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico|css|js)$).*)"],
};
