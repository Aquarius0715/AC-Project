// BFF session (backend architecture §5, §6): the OIDC tokens and the selected tenant / membership. With SESSION_STORE_URL
// they live in the server-side store (Valkey locally, ElastiCache in production) and the httpOnly cookie holds only a
// sealed random session ID, so sign-out revokes the session at once (IR382). Without it the cookie carries the session
// itself, sealed with AES-256-GCM: an opaque value that only this server can open and that any altered byte invalidates
// (IR333).
import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@redis/client";
import { z } from "zod";
import { filled } from "@ac/web/lib/filled";
import { addressFor, issuerHeaders } from "@ac/web/lib/publicOrigin";
import { serviceBase } from "@ac/web/lib/serviceUrl";


const roleSchema = z.enum(["client", "contractor", "technician", "admin"]);
type Role = z.infer<typeof roleSchema>;

export interface Session {
  accessToken: string;
  refreshToken: string | null;
  tenantId: string;
  membershipId: string;
  role: Role;
  expiresAt: number; // epoch seconds of the access token
}

// One web app per role (IR178). AC_APP_ROLE is set at build time by each app's next.config; the cookie names carry
// it because local apps share the host "localhost" (cookies are not separated by port).
export const APP_ROLE = roleSchema.parse(process.env.AC_APP_ROLE ?? "client"); // an unknown role fails at start, not as a cookie name

/** True when the app is served over HTTPS (APP_URL): its cookies are Secure and carry the cookie prefixes. */
const httpsApp = () => oidcConfig().appUrl.startsWith("https");

// On HTTPS the names carry the cookie prefixes: __Host- for the session (Secure, Path=/, no Domain) and __Secure- for
// the sign-in state (Secure, Path=/bff/auth). The browser then keeps them to this host and HTTPS, so a sibling
// subdomain cannot set or shadow them (cookie tossing, IR374). Plain-http local runs keep the plain names.
export const SESSION_COOKIE = `${httpsApp() ? "__Host-" : ""}ac_session_${APP_ROLE}`;
export const OIDC_COOKIE = `${httpsApp() ? "__Secure-" : ""}ac_oidc_${APP_ROLE}`;

/** Shortest SESSION_SECRET a deployment on HTTPS accepts. */
const MIN_SECRET_LENGTH = 32;

/** The local default secret of plain-http runs (compose.yaml uses the same value). */
const LOCAL_SECRET = "local-dev-session-secret-change-me";

/** The cookie key: 32 bytes derived from SESSION_SECRET with HKDF-SHA256 (the secret itself is never the key). On HTTPS
a missing, empty or short secret is refused rather than replaced by the local one, and so is the public local value
(IR430: it is long enough, but it is in the repository), so a deployment without its own secret cannot seal or open
a session and fails closed (IR367). Plain-http local runs keep the local default. */
export function cookieKey(): Buffer {
  return derivedKey("ac bff session cookie");
}

function derivedKey(info: string): Buffer {
  const secret = filled(process.env.SESSION_SECRET);
  if (oidcConfig().appUrl.startsWith("https") && (secret === undefined || secret.length < MIN_SECRET_LENGTH || secret.includes("change-me"))) {
    throw new Error(`SESSION_SECRET of at least ${String(MIN_SECRET_LENGTH)} characters, not the local value, is required on https`);
  }
  return Buffer.from(hkdfSync("sha256", secret ?? LOCAL_SECRET, "", info, 32));
}

const IV_BYTES = 12, TAG_BYTES = 16;

/** Seals a value for a cookie: "<iv>.<ciphertext and tag>", base64url; a fresh IV every time. */
export function seal(value: object): string {
  const iv = randomBytes(IV_BYTES);
  const c = createCipheriv("aes-256-gcm", cookieKey(), iv, { authTagLength: TAG_BYTES });
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final(), c.getAuthTag()]);
  return `${iv.toString("base64url")}.${body.toString("base64url")}`;
}

/** The sealed value when it also has the shape `schema` describes; null otherwise (a cookie of an older release too). */
export function unsealAs<T>(token: string | undefined, schema: z.ZodType<T>): T | null {
  const parsed = schema.safeParse(unseal(token));
  return parsed.success ? parsed.data : null;
}

/** Opens a sealed cookie value; null when it is missing, altered, sealed with another key, or not JSON. */
export function unseal(token: string | undefined = ""): unknown {
  const [iv64, body64, extra] = token.split(".", 3);
  if (!iv64 || !body64 || extra !== undefined) return null;
  const iv = Buffer.from(iv64, "base64url"), body = Buffer.from(body64, "base64url");
  if (iv.length !== IV_BYTES || body.length <= TAG_BYTES) return null;
  try {
    // the tag length is fixed, so a shorter tag is refused by the cipher too, not only by the length check above
    // (Node accepts 4 to 16 bytes without it, DEP0182; IR1020)
    const d = createDecipheriv("aes-256-gcm", cookieKey(), iv, { authTagLength: TAG_BYTES });
    d.setAuthTag(body.subarray(body.length - TAG_BYTES));
    return JSON.parse(Buffer.concat([d.update(body.subarray(0, body.length - TAG_BYTES)), d.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

// The cookie outlives the access token; readSession refreshes the token shortly before it expires (refresh_token
// grant) and rewrites the cookie, so a session lasts as long as the identity provider's SSO session.
const SESSION_MAX_AGE = 30 * 60;
const REFRESH_LEEWAY_SECONDS = 30;

export function cookieOptions() {
  return { httpOnly: true, sameSite: "lax" as const, secure: httpsApp(), path: "/", maxAge: SESSION_MAX_AGE };
}

/** The attributes that remove the session cookie: the Secure flag and path it was set with. A browser ignores a
deletion of a __Host- cookie that lacks them, which is what cookies.delete(name) sends (IR374). */
export function clearedCookieOptions() {
  return { ...cookieOptions(), maxAge: 0 };
}

/** The sign-in state cookie (state, PKCE verifier, return path): on /bff/auth only, for 10 minutes; 0 removes it. */
export function oidcCookieOptions(maxAge = 600) {
  return { httpOnly: true, sameSite: "lax" as const, secure: httpsApp(), path: "/bff/auth", maxAge };
}

// The e-mail address of this app's last sign-in (sealed), kept for 30 days on /bff/auth only. All four apps share one
// single sign-on session of the identity provider: a sign-in fills in this app's own account (login_hint), also after
// the session held another app's account and was ended for this sign-in (IR876).
export const LOGIN_HINT_COOKIE = `${httpsApp() ? "__Secure-" : ""}ac_login_hint_${APP_ROLE}`;
const loginHint = z.object({ email: z.email() });

export function loginHintCookieOptions() {
  return { httpOnly: true, sameSite: "lax" as const, secure: httpsApp(), path: "/bff/auth", maxAge: 30 * 24 * 60 * 60 };
}

/** The e-mail address the hint cookie holds, or null when there is none or it does not open. */
export const loginHintOf = (cookie: string | undefined): string | null => unsealAs(cookie, loginHint)?.email ?? null;

/** The sealed hint cookie value for an access token's e-mail claim, or null when the token has none. */
export function loginHintFor(accessToken: string): string | null {
  const claims = loginHint.safeParse(jwtClaims(accessToken));
  return claims.success ? seal(claims.data) : null;
}

/** The access token claims a session needs: the tenant, the membership and one of the four roles. */
/** The identity provider's token endpoint answer (authorization code and refresh grants). */
export const tokenResponse = z.object({ access_token: z.string(), refresh_token: z.string().optional(), expires_in: z.number() });
export type TokenResponse = z.infer<typeof tokenResponse>;
const sessionClaims = z.object({
  tenant_id: z.string().min(1),
  membership_id: z.string().min(1),
  role: roleSchema,
});

/** Builds a session from a token response; null when the token lacks the tenant / membership / role claims. */
export function sessionFromTokens(t: TokenResponse, previousRefresh: string | null = null): Session | null {
  const claims = sessionClaims.safeParse(jwtClaims(t.access_token));
  if (!claims.success) return null;
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? previousRefresh,
    tenantId: claims.data.tenant_id,
    membershipId: claims.data.membership_id,
    expiresAt: Math.floor(Date.now() / 1000) + t.expires_in,
    role: claims.data.role,
  };
}

/** Exchanges the refresh token for a new access token (same tenant and membership), or null when the identity provider
refuses. A provider that does not answer ends no session: it stays as it is, and the next request asks again (IR990). */
export async function refresh(s: Session): Promise<Session | null> {
  if (!s.refreshToken) return null;
  const roleConfig = oidcConfig();
  try {
    const r = await fetch(`${roleConfig.internalIssuer}/protocol/openid-connect/token`, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...issuerHeaders(s.refreshToken) },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refreshToken, client_id: roleConfig.clientId, client_secret: roleConfig.clientSecret }),
      signal: AbortSignal.timeout(3000), // the proxy refreshes on page requests: a hung provider must not hold them
    });
    if (r.status >= 500) return s;
    if (!r.ok) return null;
    const tokens = tokenResponse.safeParse(await r.json());
    if (!tokens.success) return null;
    const next = sessionFromTokens(tokens.data, s.refreshToken);
    // a refreshed token must keep the selected tenant and membership
    return next?.tenantId === s.tenantId && next.membershipId === s.membershipId ? next : null;
  } catch {
    return s;
  }
}

/** Ends the identity provider's session of a sign-in (backend architecture §6: sign-out revokes the IdP session and
its refresh token, IR357): Keycloak's back-channel logout, the refresh token posted with the client's credentials
to the internal logout endpoint. False when the provider refused or did not answer within 3 seconds. */
export async function endIdpSession(refreshToken: string): Promise<boolean> {
  const roleConfig = oidcConfig();
  try {
    const r = await fetch(`${roleConfig.internalIssuer}/protocol/openid-connect/logout`, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...issuerHeaders(refreshToken) },
      body: new URLSearchParams({ refresh_token: refreshToken, client_id: roleConfig.clientId, client_secret: roleConfig.clientSecret }),
      signal: AbortSignal.timeout(3000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** True when the access token expires within the refresh leeway. */
export function needsRefresh(s: Session): boolean {
  return s.expiresAt - REFRESH_LEEWAY_SECONDS <= Date.now() / 1000;
}

/** True when the access token is no longer accepted. */
export function isExpired(s: Session): boolean {
  return s.expiresAt <= Date.now() / 1000;
}

// ---- the server-side session store (backend architecture §6, OPEN-CT-03, IR382) ----
// A record per sign-in under the SHA-256 of a random 256-bit session ID, so the keys reveal no cookie. The value is
// sealed with the cookie key, so the store never holds a token in clear. Each read extends the idle lifetime; the
// record ends 12 hours after the sign-in however active it is. The cookie is the sealed ID; a cookie of the other mode
// is refused, so a session sealed into a cookie before the store was configured cannot bypass revocation.

/** The absolute lifetime of a stored session: 12 hours from its sign-in (backend architecture §6). */
export const ABSOLUTE_SECONDS = 12 * 60 * 60;
const STORE_TIMEOUT_MS = 2000;
/** How long a call waits for the connection to come back: a deployment that replaces the store leaves it away for
about 2.5 seconds (IR1040). */
const RECONNECT_WAIT_MS = 5000;

const sessionSchema = z.object({
  accessToken: z.string(), refreshToken: z.string().nullable(), tenantId: z.string(), membershipId: z.string(), role: roleSchema, expiresAt: z.number(),
}) satisfies z.ZodType<Session>;
const stored = z.object({ session: sessionSchema, startedAt: z.number() }); // startedAt: epoch seconds of the sign-in
type Stored = z.infer<typeof stored>;
const sealedId = z.object({ sid: z.string().min(43) });
interface StoreClient {
  getEx(key: string, options: { type: "EX"; value: number }): Promise<string | null>;
  set(key: string, value: string, options: { expiration: { type: "EX"; value: number }; condition?: "XX" }): Promise<string | null>;
  del(key: string): Promise<number>;
  readonly isReady: boolean;
  once(event: "ready", listener: () => void): unknown;
  off(event: "ready", listener: () => void): unknown;
}

let client: Promise<StoreClient> | null = null;

/** The client once connected, as the three commands this module uses; a failed connection clears it. */
async function connected(c: StoreClient & { connect: () => Promise<unknown> }): Promise<StoreClient> {
  try {
    await c.connect();
  } catch (error: unknown) {
    client = null;
    throw error;
  }
  return c;
}

/** The store's client, connected once per process; null without SESSION_STORE_URL (the cookie carries the session). A
failed connection is tried again by the next request. A lost connection is tried again every half second at most, and
a call waits for it (`ready`); commands are never queued while it is down (no offline queue). */
function store(): Promise<StoreClient> | null {
  const url = process.env.SESSION_STORE_URL;
  if (!url) return null;
  if (!client) {
    const c = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: STORE_TIMEOUT_MS, reconnectStrategy: (n: number) => Math.min(100 * 2 ** n, 500) } });
    c.on("error", (e: Error) => { console.warn(`session store: ${e.message}`); });
    client = connected(c);
  }
  return client;
}

/** A store call that gives up after 2 seconds: the session then counts as absent (fail closed). */
const timed = <T,>(p: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => { timer = setTimeout(() => { fail(new Error("session store timeout")); }, STORE_TIMEOUT_MS); });
  return Promise.race([p, late]).finally(() => { clearTimeout(timer); });
};

/** The client, ready for a command: while a lost connection comes back (the store replaced by a deployment) a call
waits for it up to 5 seconds, then counts as unanswered like a store that does not answer (IR1040). */
async function ready(c: Promise<StoreClient>): Promise<StoreClient> {
  const sc = await timed(c);
  if (sc.isReady) return sc;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let back: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, fail) => {
      back = resolve;
      sc.once("ready", resolve);
      timer = setTimeout(() => { fail(new Error("session store not back")); }, RECONNECT_WAIT_MS);
    });
  } finally {
    clearTimeout(timer);
    if (back) sc.off("ready", back);
  }
  return sc;
}
const keyOf = (id: string) => `ac:session:${createHash("sha256").update(id).digest("hex")}`;
const idOf = (cookie: string | undefined) => unsealAs(cookie, sealedId)?.sid ?? null;

/** The session a cookie value names: in store mode the live record of its sealed ID (the read extends the idle
lifetime), else the sealed session itself. Null when the cookie is missing, altered or of the other mode, when the
record was deleted or has expired, or when the store does not answer. */
export async function loadSession(cookie: string | undefined): Promise<Session | null> {
  const c = store();
  if (!c) {
    return unsealAs(cookie, sessionSchema);
  }
  const id = idOf(cookie);
  if (!id) return null;
  try {
    const opened = await ready(c);
    const rec = unsealAs((await timed(opened.getEx(keyOf(id), { type: "EX", value: SESSION_MAX_AGE }))) ?? undefined, stored);
    if (!rec) return null;
    if (Date.now() / 1000 - rec.startedAt >= ABSOLUTE_SECONDS) {
      await dropSession(cookie);
      return null;
    }
    return rec.session;
  } catch (error) {
    console.warn(`session store: ${Error.isError(error) ? error.message : String(error)}`);
    return null;
  }
}

/** The cookie value of a new sign-in: store mode stores the session under a new random ID and deletes the record the browser's previous cookie named; cookie mode seals the session. Throws when the store does not answer. */
export async function createSessionCookie(s: Session, previous?: string): Promise<string> {
  const c = store();
  if (!c) return seal(s);
  const id = randomBytes(32).toString("base64url");
  const rec: Stored = { session: s, startedAt: Math.floor(Date.now() / 1000) };
  const opened = await ready(c);
  await timed(opened.set(keyOf(id), seal(rec), { expiration: { type: "EX", value: SESSION_MAX_AGE } }));
  await dropSession(previous);
  return seal({ sid: id });
}

/** The cookie value after a token refresh: store mode rewrites the record only while it still exists, so a sign-out in another tab stays a sign-out, and keeps the cookie; cookie mode seals the new session. Null when the record is gone or the store does not answer. */
export async function renewSessionCookie(cookie: string | undefined, s: Session): Promise<string | null> {
  const c = store();
  if (!c) return seal(s);
  const id = idOf(cookie);
  if (!id || !cookie) return null;
  try {
    const sc = await ready(c);
    const rec = unsealAs((await timed(sc.getEx(keyOf(id), { type: "EX", value: SESSION_MAX_AGE }))) ?? undefined, stored);
    if (!rec) return null;
    const ok = await timed(sc.set(keyOf(id), seal({ session: s, startedAt: rec.startedAt } satisfies Stored), { expiration: { type: "EX", value: SESSION_MAX_AGE }, condition: "XX" }));
    return ok === null ? null : cookie;
  } catch (error) {
    console.warn(`session store: ${Error.isError(error) ? error.message : String(error)}`);
    return null;
  }
}

/** The anti-CSRF token of the session a cookie names (IR944), sent with the sign-out form: an HMAC, under a key derived
from SESSION_SECRET, of the sealed session ID in store mode (one per sign-in; a token refresh keeps it) or of the tenant
and membership in cookie mode (its cookie changes at each refresh). Another site can neither read nor make it. Null
without a session cookie that opens. */
export function csrfToken(cookie: string | undefined): string | null {
  const s = store() ? null : unsealAs(cookie, sessionSchema);
  const subject = store() ? idOf(cookie) : s && `${s.tenantId}:${s.membershipId}`;
  return subject === null ? null : createHmac("sha256", derivedKey("ac bff csrf")).update(subject).digest("base64url");
}

/** Whether `sent` is the anti-CSRF token of the session the cookie names, compared in constant time. */
export function csrfMatches(cookie: string | undefined, sent: string | null): boolean {
  const want = csrfToken(cookie);
  if (want === null || sent === null) return false;
  const a = Buffer.from(want), b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Deletes the stored session a cookie names (sign-out, a failed refresh, a new sign-in); cookie mode has nothing to
delete. Best effort: when the store does not answer, the record ends with its idle lifetime. */
export async function dropSession(cookie: string | undefined): Promise<void> {
  const c = store();
  const id = c ? idOf(cookie) : null;
  if (!c || !id) return;
  try {
    const opened = await ready(c);
    await timed(opened.del(keyOf(id)));
  } catch (error) {
    console.warn(`session store: ${Error.isError(error) ? error.message : String(error)}`);
  }
}

/** The signed-in session (route handlers only: refreshing rewrites or clears the cookie). */
export async function readSession(): Promise<Session | null> {
  const jar = await cookies();
  const cookie = jar.get(SESSION_COOKIE)?.value;
  const s = await loadSession(cookie);
  if (!s) return null;
  if (!needsRefresh(s)) return s;
  const next = await refresh(s);
  const renewed = next ? await renewSessionCookie(cookie, next) : null;
  if (!next || !renewed) {
    await dropSession(cookie);
    jar.set(SESSION_COOKIE, "", clearedCookieOptions());
    return null;
  }
  jar.set(SESSION_COOKIE, renewed, cookieOptions());
  return next;
}

/** A same-origin path to return to after sign-in; rejects absolute, protocol-relative ("//host") and backslash forms. */
export function safeReturnTo(v: string | null | undefined): string | null {
  return !v || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /\p{Cc}/u.test(v) ? null : v;
}

export const roleHome: Record<Session["role"], string> = { client: "/customer", contractor: "/partner", technician: "/technician", admin: "/admin" };

/** Decodes a JWT payload without verifying it (the Core API verifies every token against the JWKS). */
export function jwtClaims(token: string): Record<string, unknown> {
  const part = token.split(".", 2)[1] ?? "";
  try {
    return z.record(z.string(), z.unknown()).catch({}).parse(JSON.parse(Buffer.from(part, "base64url").toString()));
  } catch {
    return {};
  }
}

/** oidcConfig for a request that came by `hostHeader`: the issuer the browser is sent to and the app's own address take
the listed host the request named (PUBLIC_HOSTS, IR651), so a sign-in started on one address returns to that address. */
export function oidcConfigFor(hostHeader: string | null | undefined) {
  const base = oidcConfig();
  return { ...base, issuer: addressFor(base.issuer, hostHeader), appUrl: addressFor(base.appUrl, hostHeader) };
}

export function oidcConfig() {
  const issuer = process.env.OIDC_ISSUER ?? "http://localhost:8081/realms/ac";
  return {
    issuer, // browser-facing issuer (authorize redirect)
    internalIssuer: serviceBase(process.env.OIDC_INTERNAL_ISSUER ?? issuer), // server-to-server token endpoint (IR945)
    clientId: process.env.OIDC_APP_CLIENT_ID ?? "ac-customer-web",
    clientSecret: process.env.OIDC_APP_CLIENT_SECRET ?? "local-ac-web-secret",
    appUrl: process.env.APP_URL ?? "http://localhost:3000",
  };
}
