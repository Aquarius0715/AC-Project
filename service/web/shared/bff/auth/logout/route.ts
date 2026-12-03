import { NextResponse, type NextRequest } from "next/server";
import { clearedCookieOptions, csrfMatches, dropSession, endIdpSession, loadSession, oidcConfigFor, SESSION_COOKIE } from "@ac/web/lib/session";
import { sameOriginRequest } from "@ac/web/lib/securityHeaders";

// POST /bff/auth/logout: deletes the stored session, so a copy of the cookie stops working at once (IR382), ends the
// identity provider's session of this sign-in (back-channel, with the session's refresh token, IR357) and drops the
// cookie. Sign-out always succeeds for the user: when the provider cannot
// be reached, the cookie is still dropped and the provider's session ends with its own lifetime. A sign-out posted by
// another site is refused (CSRF, IR358), and so is one without the session's anti-CSRF token, which the shell's form
// carries (IR944): only a page this app served can post it. Without a session there is nothing to end, and the cookie is
// dropped all the same. It returns to /login?reauth=1&signedOut=1: the sign-in page says the person signed
// out (instead of going straight on to the provider's form, which gave no sign the sign-out happened), and its Sign in
// keeps reauth, which asks for the password again, so a provider session that could not be ended (above) does not sign the
// person straight back in.
export async function POST(req: NextRequest) {
  if (!sameOriginRequest(req.headers)) return new NextResponse(null, { status: 403 });
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await loadSession(cookie);
  if (session && !csrfMatches(cookie, await sentToken(req))) return new NextResponse(null, { status: 403 });
  await dropSession(cookie);
  if (session?.refreshToken) await endIdpSession(session.refreshToken);
  const res = NextResponse.redirect(new URL("/login?reauth=1&signedOut=1", oidcConfigFor(req.headers.get("host")).appUrl), 303);
  res.cookies.set(SESSION_COOKIE, "", clearedCookieOptions());
  return res;
}

/** The form's csrf_token field; null when the body is not a form or has none. */
async function sentToken(req: NextRequest): Promise<string | null> {
  const form = await req.formData().catch(() => null);
  const v = form?.get("csrf_token");
  return typeof v === "string" ? v : null;
}
