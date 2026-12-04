// A write whose answer was lost may have been made: the user, told that the service is unavailable, sends it again. The
// second call has to carry the same Idempotency-Key, or a request, an invoice or an invitation is made twice (IR985). A
// Server Action takes no header of the browser, so the page names the attempt in a cookie, from which the DAL makes the key
// of each write; the cookie ends with the first answer, so the same write on purpose is a new one.
import { randomId } from "@ac/web/lib/randomId";

/** The cookie with the attempt's ID. */
export const ATTEMPT_COOKIE = "ac_attempt";
/** As long as a technician may be without a connection; the Core API keeps a key for 24 hours. */
const ATTEMPT_SECONDS = 12 * 3600;

const write = (value: string, seconds: number) => {
  const secure = location.protocol === "https:" ? "; secure" : "";
  // eslint-disable-next-line unicorn/no-document-cookie -- the Cookie Store API is missing over plain HTTP (DEC-93)
  document.cookie = `${ATTEMPT_COOKIE}=${value}; path=/; max-age=${String(seconds)}; samesite=lax${secure}`;
};

/** Starts an attempt, or goes on with the one whose answer was lost. */
export function startAttempt(): void {
  if (!document.cookie.includes(`${ATTEMPT_COOKIE}=`)) write(randomId(), ATTEMPT_SECONDS);
}

/** The attempt was answered. */
export function endAttempt(): void {
  write("", 0);
}
