"use server";

// Server Actions of the HQ Jobs tab (FR-A06, DD-A06): book an agreed time internally (jobs.assign) or as an offer to a
// contractor (jobs.offer with the time locked, IR113), propose another time to the client and withdraw it, answer a
// contractor's time change (jobs.resolvePartnerSlot), hold / resume / cancel (IR56), reassign an internal job, classify
// a follow-up (IR114), review the submitted report (jobs.review), save the cost lines (jobs.saveCost), extend a
// contractor's access (jobs.extendAccess) and create a job on a customer's behalf (jobs.create); on the Plans tab save a
// plan (plans.save) and generate its next occurrence (plans.generateNext, D16); on the Contractors tab save a profile
// (contractors.save), suspend / resume offers (contractors.setOfferStatus), add a rate card (rateCards.save) and verify
// uploaded certificates (certificates.verify); on the SLA tab save a plan type's targets (sla.saveTargets). Each write
// on an existing record carries its version as the expected version; CONFLICT refreshes the page.
import { refresh } from "next/cache";
import { coreOp, CoreError } from "@ac/web/lib/dal";
import { deleteAccounts } from "@ac/web/lib/forceDelete";
import { actionFailure } from "@ac/web/lib/actionFailure";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import type { CostLine } from "@ac/web/lib/adminJobs";
import type { OpInput } from "@ac/web/lib/opTypes";

/** Why a job is not created: it needs its 1st preferred time. */
const NO_FIRST_TIME = "a job needs its 1st preferred time";

interface Slot { startAt: string; endAt: string }
type Result = { ok: true; value: null } | ({ ok: false } & ActionFailure);
const run = async (fn: () => Promise<unknown>): Promise<Result> => {
  try {
    await fn();
    refresh();
    return { ok: true, value: null };
  } catch (error) {
    if (error instanceof CoreError) {
      if (error.error.code === "CONFLICT") refresh();
      return { ok: false, code: error.error.code, messageKey: error.error.messageKey, fieldErrors: error.error.fieldErrors, retryAfterSeconds: error.error.retryAfterSeconds };
    }
    return actionFailure(error);
  }
};
const write = (version: number) => ({ write: true, expectedVersion: version });
// an update writes over the version it read; a new record has none
const writeOf = (input: { id: string | null; version: number | null }) => {
  if (!input.id) return { write: true };
  if (input.version === null) throw new Error("an update needs the version it changes");
  return write(input.version);
};

/** jobs.assign: an internal technician for the agreed time (also a reassignment at the same slot with a reason). */
export async function assignInternal(jobId: string, version: number, technicianMembershipId: string, slot: Slot, reason?: string) {
  return run(() => coreOp("jobs.assign", { jobId, technicianMembershipId, startAt: slot.startAt, endAt: slot.endAt, ...(reason?.trim() && { reason: reason.trim() }) }, write(version)));
}

/** jobs.offer: the job offered to a contractor with all the client's agreed times (IR636) and the offer and access windows and the terms version. */
export async function offerToContractor(jobId: string, version: number, input: { contractorOrgId: string; offerExpiresAt: string; accessValidFrom: string; accessValidUntil: string; termsVersion: string }) {
  return run(() => coreOp("jobs.offer", { jobId, ...input }, write(version)));
}

/** jobs.proposeSlot: one other time with the held capacity, a message (1–1000) and a reply deadline (≤ 7 days). */
export async function proposeSlot(jobId: string, version: number, slot: Slot, hold: { kind: "internal"; membershipId: string } | { kind: "contractor"; contractorOrgId: string; technicianMembershipId: null }, message: string, replyBy: string) {
  return run(() => coreOp("jobs.proposeSlot", { jobId, slot, hold, replyBy, message: message.trim() }, write(version)));
}

/** jobs.withdrawProposal: take the pending proposal back. */
export async function withdrawProposal(jobId: string, version: number, proposalId: string) {
  return run(() => coreOp("jobs.withdrawProposal", { jobId, proposalId }, write(version)));
}

/** jobs.resolvePartnerSlot: send the contractor's time to the client (reply deadline) or keep the agreed time. */
export async function resolvePartnerSlot(jobId: string, version: number, proposalId: string, decision: "send_to_client" | "keep", replyBy?: string) {
  return run(() => coreOp("jobs.resolvePartnerSlot", { jobId, proposalId, decision, ...((decision === "send_to_client") && { replyBy }) }, write(version)));
}

/** jobs.hold / jobs.resumeHold / jobs.cancel with their reason (1–1000). */
export async function holdJob(jobId: string, version: number, reason: string) { return run(() => coreOp("jobs.hold", { jobId, reason: reason.trim() }, write(version))); }
export async function resumeJob(jobId: string, version: number, reason: string) { return run(() => coreOp("jobs.resumeHold", { jobId, reason: reason.trim() }, write(version))); }
export async function cancelJob(jobId: string, version: number, cancelReason: string) { return run(() => coreOp("jobs.cancel", { jobId, cancelReason: cancelReason.trim() }, write(version))); }

/** jobs.classifyFollowUp: rework (free) or a new request, once, with a reason. */
export async function classifyFollowUp(jobId: string, version: number, classification: "rework" | "new_request", reason: string) {
  return run(() => coreOp("jobs.classifyFollowUp", { jobId, classification, reason: reason.trim() }, write(version)));
}

/** jobs.review on the latest submitted report: normal for an internal job, hq_escalation with a reason for a
contractor's job (IR31, D06); a reviewer who contributed to the version is refused (no self-review). */
export async function reviewReport(jobId: string, version: number, reportVersion: number, decision: "accept" | "return", reviewMode: "normal" | "hq_escalation", reason: string) {
  return run(() => coreOp("jobs.review", { jobId, reportVersion, decision, reviewMode, ...(reason.trim() && { reason: reason.trim() }) }, write(version)));
}

/** jobs.saveCost: the whole list of cost lines replaces the stored one (estimate / actual, per currency). */
export async function saveCosts(jobId: string, version: number, costLines: CostLine[]) {
  return run(() => coreOp("jobs.saveCost", { jobId, costLines }, write(version)));
}

/** jobs.extendAccess: a later end of the accepted offer's access window, with a reason (1–1000). */
export async function extendAccess(jobId: string, version: number, accessValidUntil: string, reason: string) {
  return run(() => coreOp("jobs.extendAccess", { jobId, accessValidUntil, reason: reason.trim() }, write(version)));
}

/** jobs.create on a customer's behalf (DD-A06 item 8): the 1st preferred time is the requested window, up to two
more, due at or after the requested end, an optional contact window. Returns the new job's id. */
export async function createJob(input: { unitId: string; type: OpInput<"jobs.create">["type"]; symptom: string; slots: Slot[]; dueAt: string | null; contactWindow: string }): Promise<{ ok: true; value: { id: string } } | ({ ok: false } & ActionFailure)> {
  const [first, ...alternatives] = input.slots;
  if (!first) throw new Error(NO_FIRST_TIME);
  try {
    const job = await coreOp<{ id: string }>("jobs.create", {
      unitId: input.unitId, type: input.type, symptom: input.symptom.trim(), requestedStart: first.startAt, requestedEnd: first.endAt, alternativeSlots: alternatives,
      ...(input.dueAt && { dueAt: input.dueAt }), ...(input.contactWindow.trim() && { contactWindow: input.contactWindow.trim() }),
    }, { write: true });
    return { ok: true, value: { id: job.id } };
  } catch (error) {
    return actionFailure(error);
  }
}

type Failure = { ok: false } & ActionFailure;
const failure = (e: unknown): Failure => {
  if (e instanceof CoreError) {
    if (e.error.code === "CONFLICT") refresh();
    return { ok: false, code: e.error.code, messageKey: e.error.messageKey, fieldErrors: e.error.fieldErrors, retryAfterSeconds: e.error.retryAfterSeconds };
  }
  return actionFailure(e);
};

/** plans.save: a new plan for a unit, or the plan's recurrence and next date (monthly, every 1–12 months, the next date in
the future, stored in UTC with its day in Malaysia as the anchor day). Returns the plan id. */
export async function savePlan(input: { id: string | null; version: number | null; unitId: string; intervalMonths: number; nextDueAt: string }): Promise<Failure | { ok: true; value: { id: string } }> {
  try {
    const p = await coreOp<{ id: string }>("plans.save", { ...(input.id && { id: input.id }), unitId: input.unitId, recurrence: { kind: "monthly", intervalMonths: input.intervalMonths }, nextDueAt: input.nextDueAt },
      writeOf(input));
    refresh();
    return { ok: true, value: { id: p.id } };
  } catch (error) {
    return failure(error);
  }
}

/** plans.generateNext: one periodic job (requested) for the saved next date; a date that already has its job, or a plan
that changed meanwhile, is CONFLICT and the page shows the latest plan. Returns the job id. */
export async function generateJob(planId: string, version: number, occurrenceDate: string): Promise<Failure | { ok: true; value: { id: string } }> {
  try {
    const j = await coreOp<{ id: string }>("plans.generateNext", { id: planId, occurrenceDate }, write(version));
    refresh();
    return { ok: true, value: { id: j.id } };
  } catch (error) {
    return failure(error);
  }
}

const value = async <T,>(fn: () => Promise<T>): Promise<Failure | { ok: true; value: T }> => {
  try {
    const v = await fn();
    refresh();
    return { ok: true, value: v };
  } catch (error) {
    return failure(error);
  }
};

/** organizations.save: a new contractor company (IR465) — Add contractor creates it, then its profile. */
export async function createContractorOrganization(name: string) {
  return value(async () => {
    const o = await coreOp<{ id: string; name: string }>("organizations.save", { name: name.trim(), kind: "contractor", status: "active" }, { write: true });
    return { id: o.id, name: o.name };
  });
}

/** contractors.save: a new profile for a contractor organization, or the profile (with its version). */
export async function saveContractor(input: { id: string | null; version: number | null; organizationId: string; registrationNo: string; serviceAreas: string[]; contactEmail: string; insuranceValidUntil: string | null }) {
  return value(async () => {
    const p = await coreOp<{ id: string }>("contractors.save", { ...(input.id && { id: input.id }), organizationId: input.organizationId, registrationNo: input.registrationNo.trim(),
      serviceAreas: input.serviceAreas, contactEmail: input.contactEmail.trim(), insuranceValidUntil: input.insuranceValidUntil }, writeOf(input));
    return { id: p.id };
  });
}

/** plans.delete: a plan that has made no job (DEC-103); a plan with jobs stays with its history. */
export async function deletePlan(id: string, version: number, reason: string) {
  return value(async () => { await coreOp("plans.delete", { id, reason: reason.trim() }, write(version)); return null; });
}

/** rateCards.delete: a rate card that has not started (DEC-103); rate cards have no expected version. */
export async function deleteRateCard(id: string, reason: string) {
  return value(async () => { await coreOp("rateCards.delete", { id, reason: reason.trim() }, { write: true }); return null; });
}

/** contractors.delete (when the company has a profile) and then organizations.delete: a company registered by mistake is
removed as it was made (DEC-103); one with jobs, offers, certificates, payouts or users is refused with the reason. With
`force` (the data.forceDelete holder) its accounts go too, even those with history, before the organization. */
export async function deleteContractor(org: { id: string; version: number }, profile: { id: string; version: number } | null, reason: string, force = false) {
  return value(async () => {
    const why = reason.trim();
    if (profile) await coreOp("contractors.delete", { force, id: profile.id, reason: why }, write(profile.version));
    if (force) await deleteAccounts(org.id, why);
    await coreOp("organizations.delete", { id: org.id, reason: why }, write(org.version));
    return null;
  });
}

/** contractors.setOfferStatus: suspend or resume new offers with a reason (open offers and jobs continue, IR111). */
export async function setOfferStatus(contractorOrgId: string, version: number, status: "active" | "suspended", reason: string) {
  return value(async () => { await coreOp("contractors.setOfferStatus", { contractorOrgId, status, reason: reason.trim() }, write(version)); return null; });
}

/** rateCards.save: a new rate card version effective from a future date. */
export async function saveRateCard(input: OpInput<"rateCards.save">) {
  return value(async () => { const r = await coreOp<{ id: string; version: number }>("rateCards.save", input, { write: true }); return { id: r.id, version: r.version }; });
}

/** certificates.verify: approve an uploaded certificate (it then counts as the qualification) or reject it with a reason. */
export async function verifyCertificate(certificateId: string, version: number, decision: "approve" | "reject", reason: string) {
  return value(async () => { await coreOp("certificates.verify", { certificateId, decision, ...((decision === "reject") && { reason: reason.trim() }) }, write(version)); return null; });
}

/** sla.saveTargets: a plan type's new targets from now or later (jobs created afterwards use them; IR131 item 4). */
export async function saveSlaTargets(input: OpInput<"sla.saveTargets">) {
  return value(async () => { const t = await coreOp<{ version: number }>("sla.saveTargets", input, { write: true }); return { version: t.version }; });
}


interface InstallationInput {
  requestId: string; customerOrgId: string; propertyId: string; spaceId: string | null; modelId: string; names: string[];
  symptom: string; slots: Slot[]; contactWindow: string;
}

/** What every installation job of a request takes: the request, the work description, its times and contact window. */
type RequestJob = Pick<InstallationInput, "requestId" | "symptom" | "slots" | "contactWindow">;

/** The installation job of a request on one unit, with the request's 1st preferred time and the other two. */
async function installationJob(input: RequestJob, unitId: string): Promise<void> {
  const [first, ...alternatives] = input.slots;
  if (!first) throw new Error(NO_FIRST_TIME);
  await coreOp("jobs.create", {
    unitId, type: "installation", symptom: input.symptom.trim(), requestedStart: first.startAt, requestedEnd: first.endAt, alternativeSlots: alternatives,
    installationRequestId: input.requestId, ...(input.contactWindow.trim() && { contactWindow: input.contactWindow.trim() }),
  }, { write: true });
}

/** One planned unit and its installation job for a name. */
async function makeInstallationJob(input: InstallationInput, name: string): Promise<void> {
  if (input.slots.length === 0) throw new Error(NO_FIRST_TIME);
  const unit = await coreOp<{ id: string }>("units.save", {
    customerOrgId: input.customerOrgId, propertyId: input.propertyId, spaceId: input.spaceId, displayName: name.trim(), modelId: input.modelId,
    type: "split", installState: "planned", installedAt: null, serviceScope: ["indoor", "outdoor"],
  }, { write: true, idempotencyKey: crypto.randomUUID() }); // two units of a request may have the same name
  await installationJob(input, unit.id);
}

/** The units and jobs HQ makes for one installation request (FR-C20, DEC-107): a planned unit and an installation job
linked to the request for each name. The pairs do not depend on each other (the Core API locks the request while it counts
its jobs, so no more than the request's number is made); a refusal of one leaves the others, which the page shows as the
request's jobs, and the next approval makes the units still missing. */
export async function approveInstallationRequest(input: InstallationInput): Promise<{ ok: true; value: { made: number } } | ({ ok: false } & ActionFailure)> {
  const results = await Promise.allSettled(input.names.map((name) => makeInstallationJob(input, name)));
  refresh();
  const refused = results.find((r) => r.status === "rejected");
  return refused ? actionFailure(refused.reason) : { ok: true, value: { made: results.filter((r) => r.status === "fulfilled").length } };
}

/** The installation jobs HQ makes for a request that names existing aircons (DEC-113): one per named unit still
without one, on the installed unit itself (no planned unit; the job fits the IoT device), each independent as above. */
export async function approveExistingUnits(input: RequestJob & { unitIds: string[] }): Promise<{ ok: true; value: { made: number } } | ({ ok: false } & ActionFailure)> {
  const results = await Promise.allSettled(input.unitIds.map((unitId) => installationJob(input, unitId)));
  refresh();
  const refused = results.find((r) => r.status === "rejected");
  return refused ? actionFailure(refused.reason) : { ok: true, value: { made: results.length } };
}

export async function declineInstallationRequest(id: string, version: number, reason: string) {
  return run(() => coreOp("installationRequests.decline", { id, reason: reason.trim() }, write(version)));
}
