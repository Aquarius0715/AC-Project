// A Server Action call that gets no answer at all (the browser offline, the app server restarting) rejects in the
// browser. Every screen that runs one reads that as the failure a Core API without an answer gives (IR683): unavailable,
// with the screen and what the user typed kept, instead of the error boundary or a screen stuck in its pending state
// (IR717, IR718). Next's own control flow (a redirect, not found) goes on.
import { unstable_rethrow } from "next/navigation";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import { endAttempt, startAttempt } from "@ac/web/lib/attempt";

type Failed = { ok: false } & ActionFailure;

/** The failure of a Server Action call that got no answer. */
export const unreachableFailure = (): Failed => ({ ok: false, code: "UNAVAILABLE", messageKey: "error.unavailable", fieldErrors: {} });

/** Whether an answer says that the Core API gave none: the write may have been made, as without any answer. */
const isUnavailable = (answer: unknown): boolean => typeof answer === "object" && answer !== null && "code" in answer && answer.code === "UNAVAILABLE";

/** Whether it is Next's own control flow (a redirect, not found). */
function isControlFlow(error: unknown): boolean {
  try {
    unstable_rethrow(error);
    return false;
  } catch {
    return true;
  }
}

/** The action's answer, or `fallback` of the unavailable failure when the call got none: for an action whose answer is
not `{ ok }`-shaped (a failure or null, counts with a failure). */
export async function orUnreachable<R>(call: () => Promise<R>, fallback: (failure: Failed) => R): Promise<R> {
  startAttempt(); // a call sent again after a lost answer is the same write (IR985)
  try {
    const answer = await call();
    if (!isUnavailable(answer)) endAttempt();
    return answer;
  } catch (error) {
    if (isControlFlow(error)) {
      endAttempt(); // a redirect is an answer
      throw error;
    }
    return fallback(unreachableFailure());
  }
}

/** The answer of an `{ ok }`-shaped action, or the unavailable failure when the call got none. */
export function reached<R>(call: () => Promise<R>): Promise<R | Failed> {
  return orUnreachable<R | Failed>(call, (failure) => failure);
}
