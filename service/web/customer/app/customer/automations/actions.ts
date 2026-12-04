"use server";

// Server Actions of the customer automations page (FR-C04, FR-C05). Each one is a public endpoint: the DAL verifies
// the session and the Core API authorizes it (automations.*: client:control.execute:self; consents.*: own membership).
import { refresh } from "next/cache";
import { coreNow, coreOp } from "@ac/web/lib/dal";
import { actionFailure } from "@ac/web/lib/actionFailure";
import type { ApiAutomation, ApiConsent, ApiDecision } from "@ac/web/lib/clientAutomations";
import type { OpInput } from "@ac/web/lib/opTypes";
import { parsePresenceResult, type PresenceResult } from "@ac/web/lib/presence";
import { z } from "zod";

export type ActionResult<T = null> = { ok: true; value: T } | { ok: false; messageKey: string; code: string; fieldErrors: Record<string, string>; retryAfterSeconds?: number | null };

async function run<T>(fn: () => Promise<T>, write = true): Promise<ActionResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return actionFailure(error);
  } finally {
    if (write) refresh();
  }
}

/** automations.save (create without a version, update with the rule's version); saving sends no Command (AT-C04-N item 2). */
export async function saveAutomation(input: OpInput<"automations.save">, version: number | null) {
  return run(() => coreOp<ApiAutomation>("automations.save", input, { write: true, ...((version !== null) && { expectedVersion: version }) }));
}
/** Approve the version and weekday shown on one proposal card. */
export async function approveStartProposal(selection: unknown) {
  const p = z.object({
    id: z.uuid(), proposalId: z.uuid(), weekday: z.number().int().min(1).max(7), version: z.number().int().positive(),
  }).safeParse(selection);
  if (!p.success) {
    return { ok: false, code: "VALIDATION", messageKey: "error.validation", fieldErrors: {} } satisfies ActionResult;
  }
  const { version, ...input } = p.data;
  return run(async () => {
    await coreOp<ApiAutomation>("automations.approveStartProposal", input, {
      write: true, expectedVersion: version, idempotencyKey: input.proposalId,
    });
    return null;
  });
}

/** automations.delete: the rule stops; its Commands and run log stay (IR214). */
export async function deleteAutomation(id: string, version: number) {
  return run(() => coreOp<{ id: string; deleted: true }>("automations.delete", { id }, { write: true, expectedVersion: version }));
}
/** consents.update (location_automation): withdrawing disables the location rules (IR53); granting re-enables none. */
export async function updateConsent(granted: boolean, version: number) {
  return run(() => coreOp<ApiConsent>("consents.update", { purpose: "location_automation", granted }, { write: true, expectedVersion: version }));
}
/** automations.simulate of the AC for a synthetic event at the current tick of the business clock (IR21): the saved
rules decide, nothing is stored or sent. */
export async function testEvent(unitId: string, facts: Omit<OpInput<"automations.simulate">["facts"][number], "unitId" | "observedAt">[]) {
  return run(async () => {
    const now = await coreNow();
    const at = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
    const r = await coreOp<{ results: ApiDecision[] }>("automations.simulate", {
      eventId: crypto.randomUUID(), occurredAt: at, unitIds: [unitId], phase: "condition", facts: facts.map((f) => ({ ...f, unitId, observedAt: at })),
    });
    return { at, decision: r.results.find((d) => d.unitId === unitId) ?? null };
  }, false);
}
/** presence.report (DEC-109, IR826): this device's position against the pins of the customer's homes and offices; only home or away is kept, and the household's arrival or departure runs the location automations. The argument comes from the network, so its shape is checked here (the ranges by the Core API); nothing on the page changes, so no refresh. */
export async function reportPresence(fix: unknown): Promise<ActionResult<PresenceResult | null>> {
  const input = z.object({ latitude: z.number(), longitude: z.number(), accuracyMeters: z.number() }).safeParse(fix);
  return input.success
    ? run(async () => parsePresenceResult(await coreOp<unknown>("presence.report", input.data, { write: true, idempotencyKey: crypto.randomUUID() })), false)
    : { ok: false, code: "VALIDATION", messageKey: "error.validation", fieldErrors: { latitude: "error.invalid" } };
}

