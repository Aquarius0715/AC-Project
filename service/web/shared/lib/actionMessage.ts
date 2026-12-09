// Readable text for a failed Server Action (DATA_SOURCE=API): the ServiceError code, message key and field errors of
// the Core API turned into one toast line. Pure code shared by every client view that calls Server Actions. The line
// is in the display language (`t`, IR269); a field name and a domain message key are humanized English, because the
// API sends keys, not texts.
import { translator, type T, textOf } from "@ac/web/lib/i18n";
import { lookup } from "@ac/web/lib/lookup";

export interface ActionFailure { code: string; messageKey: string; fieldErrors: Record<string, string>; retryAfterSeconds?: number | null }

/** Whether the same call may succeed shortly: there was no answer, or there were too many calls. */
export const isPassing = (f: Pick<ActionFailure, "code">): boolean => ["UNAVAILABLE", "TIMEOUT", "RATE_LIMITED"].includes(f.code);

const fieldText: Record<string, string> = {
  "error.required": "{field} is required",
  "error.length": "{field} is too short or too long",
  "error.invalid": "{field} is not valid",
  "error.range": "{field} is out of range",
  "error.past": "{field} must not be in the past",
  "error.future": "{field} must not be in the future",
  "error.duplicate": "{field} is already used",
  "error.mqttNodeFormat": "The MQTT node ID needs 1–64 letters, digits, hyphens or underscores",
  "error.count": "{field} has the wrong number of entries",
  "error.invalidFile": "{field} is not an accepted file — check its type and size", // the bytes, the type or the size (IR308)
  // the person does not get this notice on that channel, e.g. WhatsApp without a phone number on the account (IR578)
  "errors.recipient_ineligible": "This person does not get this notice on that channel",
  // the address belongs to someone who still has access, here or elsewhere (IR461, IR462)
  "errors.email_taken": "{field} belongs to someone who still has access — use another address or ask HQ",
  // HQ ended this person's access: only HQ gives it back, not a new account (IR508)
  "errors.revoked_by_hq": "HQ ended this person's access — only HQ can give it back",
  // a QR check-in with another unit's label, or one the technician's units do not have (jobs.checkIn, IR486)
  // a cause invoice of the restriction has a payment under way (restrictions.execute, IR773)
  "errors.payment_processing": "A payment of a cause invoice is in progress — wait for it to be confirmed or to fail",
  "errors.qr_unit_mismatch": "The scanned QR label is not this job's unit — scan the label on this AC, or check in manually with a reason",
  // the server measures the device's fix against the site's pin (jobs.checkIn, DEC-109, IR825)
  "errors.too_far": "You are more than 200 m from the site — move closer and try again, or check in manually with a reason",
  "errors.site_location_missing": "HQ has not set this site's location yet — check in manually with a reason",
  "errors.position_inaccurate": "Your location is not precise enough — move into the open and try again, or check in manually with a reason",
};
// the refusals of the user management and assignment (IR416, IR417, IR420, IR421, IR433) say what to do
const keyText: Record<string, string> = {
  // a node ID belongs to one device (IR635)
  "error.duplicateMqttNode": "Another device already has this MQTT node ID",
  "errors.own_account": "You can’t change or remove your own account",
  "errors.last_owner": "The last active owner can’t be demoted, disabled or removed",
  "errors.last_contractor": "Your company keeps one active contractor — this one can’t be disabled or removed",
  // losing the permission, ending or starting later: the tenant keeps someone who can manage access (IR472)
  "errors.last_identity_admin": "At least one active membership must keep “Edit users & roles” — give it to another HQ membership first, then change this one",
  "errors.access_expired": "This account’s access period has ended — set a new access end first",
  // HQ ended the access in Access & roles: no access end, enabling or role change brings it back (IR508)
  "errors.revoked_by_hq": "HQ ended this account's access — only HQ can give it back",
  // an HQ account works only in the HQ app, signed in with the one-time code (DEC-85, IR510)
  "errors.hq_app_required": "An HQ account works in the HQ app — sign in there",
  // one card attempt at a time, and a paid invoice is not paid again (IR447, IR474)
  "errors.invoice_has_payment": "This invoice already has a payment in progress or recorded — finish or fail that one first",
  // an invoice of the contract already covers part of the period (IR469)
  "errors.invoice_period_exists": "This contract already has an invoice for part of this period — choose a period after it",
  // deleting or unbinding a device, deleting a model (DEC-103): what keeps it, and what to do first
  "error.deviceBound": "This device is bound to a unit — unbind it first",
  "error.deviceBusy": "This device has an operation under way — wait until it ends",
  "error.deviceInCampaign": "This device is in a firmware campaign that has not ended — wait for it or abort the campaign",
  "error.campaignActive": "This campaign has not ended — abort it first",
  "error.customerHasUnits": "This customer still has units — delete them first",
  // a property or unit save, an import preview or commit (IR751): the customer is inactive; an import's checked preview is gone
  "error.customerInactive": "This customer is inactive — activate it first",
  "error.previewExpired": "The checked file has expired or changed — check it again, then import",
  // archiving or deactivating what is still in use, deleting a unit with history (D05, DD-A02)
  "error.customerActive": "This customer still has units, open jobs or current contracts — archive or end them before deactivating",
  "error.notEmpty": "This place still has units or spaces in it — move or archive them first",
  "error.unitActive": "This unit is still in use — a current contract, an open job, a bound device, a restriction, or a command or check still running — end or remove them before archiving",
  "error.unitInUse": "This unit has history (jobs, contracts, invoices, telemetry or devices), so it cannot be deleted — archive it instead",
  // undoing a unit import (IR111): once, within 24 h, while nothing else uses what it created
  "error.alreadyUndone": "This import has already been undone",
  "error.undoWindowClosed": "The 24-hour undo period for this import has ended",
  "error.importPlaceInUse": "Other units or spaces were added to the imported places — the import can no longer be undone",
  "error.importUnitInUse": "An imported unit now has telemetry, jobs or other history — the import can no longer be undone",
  // binding and operating devices, device models, firmware campaign retries
  "error.alreadyBound": "This device is already bound to this unit",
  "error.unitHasDevice": "This unit already has a device — unbind it first",
  "error.unitRequested": "An air conditioner you chose is already in a request waiting for HQ — wait for HQ's decision or cancel that request",
  "error.unitBusy": "Another operation is running on this unit — try again when it has finished",
  "error.duplicateModel": "A capability for this manufacturer and model exists already",
  "error.retryOnlyFailedOrSkipped": "Only a failed or skipped device can be retried",
  // the Idempotency-Key of a write (D04): another body under the same key, or the first send still running
  "error.idempotencyKeyReused": "This request was already sent with different contents — reload the page and try again",
  "error.requestInProgress": "The same request is still being processed — try again in a moment",
  // the shared keys of many refusals (IR758): a state that no longer allows it, a clash with another record or a change
  // at the same moment (a unique or exclusion violation), a request that ran out of time, a device that is not online
  "error.invalidState": "This is no longer possible in its current state — reload the page to see the latest state",
  "error.conflict": "This clashes with another record, or with a change made at the same moment — reload the page and try again",
  "error.timeout": "The request took too long — check whether the change was saved, then try again",
  "error.offline": "The device is offline — try again when it is back online",
  // device and organization refusals named by a shared key (IR758); some screens word them with more detail
  "error.deviceNotBound": "This device is not bound to a unit — bind it first",
  "error.duplicateSerial": "Another device already has this serial number",
  "error.tamperUnresolved": "This device has an unresolved tamper alert — resolve it first",
  "error.duplicateName": "This name is already used",
  "error.unitArchived": "This unit is archived",
  "error.customerInUse": "This customer has jobs, contracts, invoices, reports or users, so it cannot be deleted",
  "error.contractorInUse": "This contractor has jobs, offers, certificates, payouts or users, so it cannot be deleted",
  "error.orgHasProfile": "This organization still has a customer or contractor profile — delete that first",
  "error.orgHasUsers": "This organization still has users — remove them first",
  "error.orgOperator": "The operator organization cannot be deleted",
  "error.planHasJobs": "This plan has made a job, so it cannot be deleted",
  "error.rateCardStarted": "This rate card has started, so it cannot be deleted",
  "error.baselineCited": "An MRV report cites this baseline, so it cannot be deleted",
  "error.factorCited": "An MRV report cites this factor, so it cannot be deleted",
  "error.factorDefault": "This is the default factor of the energy summary, so it cannot be deleted",
  "error.reportReviewed": "This report was reviewed, so it cannot be deleted",
  "error.memberUsed": "This account has acted or has an assignment or certificate, so it cannot be deleted — revoke the access instead",
  "error.memberHasOthers": "This person has another account — delete or end that first",
  "error.memberSelf": "You cannot delete the account you are signed in with",
  // a forced delete without the Data deletion permission (data.forceDelete)
  "errors.force_delete_not_allowed": "You are not allowed to force a delete — ask HQ for the Data deletion permission",
  "error.notBound": "This device is not bound to a unit",
  "error.modelInUse": "Units still use this model — change their model first",
  "error.modelInCampaign": "A firmware campaign names this model, so it cannot be deleted",
  "errors.technician_booked": "This technician still has an assigned job — reassign it first",
  "errors.technician_access_ends": "This technician's access ends before the visit — choose another technician or ask HQ to extend it",
  "errors.invite_pending": "This user hasn’t signed in yet — remove them, or wait until they have",
  "errors.invite_not_pending": "Only a user who hasn’t signed in yet gets the set-up e-mail again",
  // the refusals clients, technicians and contractors meet, in their language instead of the humanized key (IR1027)
  "errors.device_unknown": "The unit has no device that can be reached, so nothing was sent",
  "errors.device_power_lost": "The unit has lost power, so nothing was sent",
  "errors.device_offline": "The device is offline, so nothing was sent",
  "errors.device_connecting": "The device is still connecting — try again in a moment",
  "errors.device_error": "The device reports an error, so nothing was sent",
  "errors.draft_exists": "This job already has a report — the page now shows it",
  "errors.too_many_attachments": "A report holds at most 10 photos",
  "errors.not_payable_yet": "A statement is marked paid only once it is approved and its pay date has come",
  "errors.inquiry_answered": "This inquiry has already been answered — the page now shows the answer",
  "errors.reminder_not_due": "This invoice is not overdue, so no reminder was sent",
  "errors.two_factor_enabled": "Two-step verification is already on",
  "errors.two_factor_disabled": "Two-step verification is already off",
  "errors.self_promotion": "You cannot give yourself a permission you did not have",
  "error.notOnUnit": "The device to replace is no longer on this unit — reload the page",
  "errors.unit_archived": "This unit is archived",
};
const codeText: Record<string, string> = {
  FORBIDDEN: "You don't have permission for this action",
  NOT_FOUND: "This item no longer exists or is outside your scope",
  UNAVAILABLE: "The service is unavailable — try again shortly",
  UNAUTHENTICATED: "Your session ended — sign in again",
  VALIDATION: "Check the entered values",
};

/** "invoice_has_payment" → "Invoice has payment"; "paymentReference" → "Payment reference". */
const humanize = (s: string) => {
  const t = s.replace(/^errors?\./, "").replaceAll(/[._]/g, " ").replaceAll(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** A field of a refusal in words: its last part, humanized ("newUser.email" → "Email"). */
export const fieldName = (field: string) => humanize(field.split(".").pop() ?? field);

/** The field errors of a refusal under the form's own names (`fields` maps an API field to one, the rest are left out),
each worded as the toast words it: the text under the field to fix (IR586). */
export function fieldErrorTexts<K extends string>(r: ActionFailure, fields: Record<string, K>, t: T = translator("en")): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const [field, key] of Object.entries(r.fieldErrors)) {
    const form = lookup(fields, field);
    if (form) Object.assign(out, { [form]: actionMessage({ ...r, fieldErrors: { [field]: key } }, t) });
  }
  return out;
}

export function actionMessage(r: ActionFailure, t: T = translator("en")): string {
  const [field, key] = Object.entries(r.fieldErrors)[0] ?? [];
  if (field && key) {
    const name = fieldName(field);
    const text = lookup(fieldText, key);
    return text ? t(text, { field: name }) : t("{field} — {problem}", { field: name, problem: humanize(key).toLowerCase() });
  }
  if (r.messageKey === "errors.automation_proposal_changed") return t("The suggestion changed. Review the latest suggestions before approving.");
  if (r.messageKey === "errors.automation_proposal_timing") return t("This schedule is running or waiting to be evaluated. Try again after it finishes.");
  if (r.messageKey === "error.versionConflict") return t("Someone changed this in the meantime — the screen now shows the latest version");
  // the write limit per member (IR375): how long to wait, as the implementation contracts ask for RATE_LIMITED
  if (r.code === "RATE_LIMITED") {
    // the set-up e-mail goes at most every 5 minutes per user (IR423, IR461)
    // a contractor or a customer owner adds at most 30 accounts a day (IR464)
    if (r.messageKey === "errors.too_many_accounts") {
      return t("Many users were added in the last 24 hours — you can add more in {h} h", { h: Math.max(1, Math.ceil((r.retryAfterSeconds ?? 86_400) / 3600)) });
    }
    if (r.messageKey === "errors.invite_recently_sent") {
      return t("The set-up e-mail was sent a moment ago — send it again in {m} min", { m: Math.max(1, Math.ceil((r.retryAfterSeconds ?? 300) / 60)) });
    }
    // the read limit per member (IR1057)
    if (r.messageKey === "error.tooManyRequests") {
      return r.retryAfterSeconds ? t("Too many requests in a short time — try again in {s} s", { s: r.retryAfterSeconds }) : t("Too many requests in a short time — try again shortly");
    }
    return r.retryAfterSeconds ? t("Too many changes in a short time — try again in {s} s", { s: r.retryAfterSeconds }) : t("Too many changes in a short time — try again shortly");
  }
  const known = keyText[r.messageKey];
  if (known) return t(known);
  if (r.messageKey.startsWith("errors.")) return humanize(r.messageKey);
  return textOf(codeText, r.code, t) ?? `${r.code}: ${humanize(r.messageKey)}`;
}
