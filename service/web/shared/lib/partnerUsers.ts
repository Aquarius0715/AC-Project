// Company users of a contractor (FR-P11, DD-P11, IR416): the PartnerUser rows of partnerUsers.list as table rows, the
// add form's checks and the actions each row offers. Pure code, shared by the partner Users page in API mode and
// its Phase 1A demo (partnerUsersDemo.ts). Texts in the display language, times in the display time zone (IR267).
import { EN, showDate, showTime, type I18n } from "@ac/web/lib/i18n";
import { klDate, klStart } from "@ac/web/lib/partnerTeam";
import { oneOf } from "@ac/web/lib/oneOf";
import { codePoints, isEmail, utf8Length } from "@ac/web/lib/text";
import { isAfter, isBefore } from "@ac/web/lib/order";

const CONTRACTOR = "contractor";

export type PartnerRole = "contractor" | "technician";
export type PartnerStatus = "invited" | "active" | "disabled";
/** PartnerUser of service-contracts.ts. */
export interface ApiPartnerUser {
  id: string; version: number; organizationId: string; membershipId: string | null; email: string; displayName: string | null; partnerRole: PartnerRole;
  status: PartnerStatus; lastSignInAt: string | null; accessUntil: string | null; invitedAt: string; invitedByMembershipId: string;
  /** an active technician who holds an assigned job (IR432); absent in the demo data */
  booked?: boolean;
  /** HQ ended the access in Access & roles: only HQ gives it back (IR508); absent in the demo data */
  revokedAt?: string | null;
}
/** What a row may do: nothing on the caller's own account; the last active contractor, and a technician who holds an
assigned job (IR421, IR432), cannot be disabled or removed. `access` changes a technician's access end (IR461). */
interface RowActions { resend: boolean; access: boolean; disable: boolean; enable: boolean; remove: boolean }
export interface PartnerUserRow {
  id: string; version: number; email: string; name: string | null; role: PartnerRole; status: PartnerStatus; sub: string; access: string; lastSignIn: string;
  you: boolean; lastContractor: boolean; booked: boolean; ended: boolean; actions: RowActions;
  /** HQ ended the access (IR508): nothing gives it back here — no access end, enabling or set-up e-mail */
  revoked: boolean;
  /** the access end's Kuala Lumpur date, for the access dialog */
  accessDate: string | null;
}

export const PARTNER_ROLES: PartnerRole[] = [CONTRACTOR, "technician"];
export const roleLabel: Record<PartnerRole, string> = { contractor: "Contractor", technician: "Technician" };
export const statusLabel: Record<PartnerStatus, string> = { invited: "Not signed in yet", active: "Active", disabled: "Disabled" };
export const PARTNER_STATUSES: PartnerStatus[] = ["active", "invited", "disabled"];

/** The rows by name (one without a name by its e-mail), the caller's own account marked and without actions. An account whose
access end has passed by `now` (the business clock) reads as ended: nothing to disable, resend or enable, a technician's
access end can move again (IR461), and it can be removed. A disabled account's access end is the one it keeps for its
return, and the Core API refuses to enable it once that has passed (`errors.access_expired`, IR1019). */
export function partnerUserRows(us: ApiPartnerUser[], self: string | null, i: I18n = EN, now?: Date): PartnerUserRow[] {
  const { t } = i;
  const contractors = us.filter((u) => u.partnerRole === CONTRACTOR && u.status === "active").length;
  return [...us].toSorted((a, b) => (a.displayName ?? a.email).localeCompare(b.displayName ?? b.email)).map((u) => {
    const isYou = !!self && u.membershipId === self;
    const isLastContractor = u.partnerRole === CONTRACTOR && u.status === "active" && contractors === 1;
    const isInvited = u.status === "invited";
    const isEnded = !!now && !!u.accessUntil && Date.parse(u.accessUntil) <= now.getTime();
    const isBooked = !!u.booked && u.status === "active";
    const isRevoked = !!u.revokedAt;
    const noEnd = isInvited ? "—" : t("No end date"); // an invitation has no access period yet
    return {
      id: u.id, version: u.version, email: u.email, name: u.displayName, role: u.partnerRole, status: u.status, you: isYou, lastContractor: isLastContractor, booked: isBooked, ended: isEnded, revoked: isRevoked,
      sub: u.displayName ? u.email : t("invited {date}", { date: showDate(u.invitedAt, i.display) }),
      access: u.accessUntil ? showDate(u.accessUntil, i.display) : noEnd,
      lastSignIn: u.lastSignInAt ? showTime(u.lastSignInAt, i.display) : "—",
      accessDate: u.accessUntil ? klDate(u.accessUntil) : null,
      actions: isYou
        ? { resend: false, access: false, disable: false, enable: false, remove: false }
        : { resend: isInvited && !!u.membershipId && !isEnded && !isRevoked, access: u.partnerRole === "technician" && !!u.membershipId && !isRevoked, disable: u.status === "active" && !isLastContractor && !isBooked && !isEnded, enable: u.status === "disabled" && !isRevoked && !isEnded, remove: !isLastContractor && !isBooked },
    };
  });
}

/** A plain address up to 254 bytes (as partnerUsers.save counts), not yet used by another account of the company (case-insensitive). */
export function partnerInviteError(email: string, us: { id: string; email: string }[], t = EN.t, self?: string): string | undefined {
  const e = email.trim();
  if (utf8Length(e) > 254 || !isEmail(e)) return t("A valid email address (up to 254 characters)");
  if (us.some((u) => u.id !== self && u.email.toLowerCase() === e.toLowerCase())) return t("Already a user of your company");
  return undefined;
}

/** A reason of 1–1000 characters (trimmed), as partnerUsers.save and partnerUsers.remove require. */
export function reasonError(reason: string, t = EN.t): string | undefined {
  const n = codePoints(reason.trim());
  return n < 1 || n > 1000 ? t("A reason of 1–1000 characters") : undefined;
}

/** The status filter of the URL (`?status=`), or all. */
export const statusFilter = (v = ""): PartnerStatus | null => oneOf(PARTNER_STATUSES, v, null);

/** A display name of 1–120 characters (trimmed), as a new user needs (IR461). */
export function nameError(name: string, t = EN.t): string | undefined {
  const n = codePoints(name.trim());
  return n < 1 || n > 120 ? t("A name of 1–120 characters") : undefined;
}

/** How far ahead a contractor sets a technician's access end (IR461: at most a year). */
export const ACCESS_MAX_DAYS = 365;
/** The Kuala Lumpur date `n` days after `date` (YYYY-MM-DD). */
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The instant an access end date closes: the last second of that day in Kuala Lumpur. */
export const accessEnd = (date: string) => new Date(Date.parse(klStart(addDays(date, 1))) - 1000).toISOString();
/** An access end date from today (the business day in Kuala Lumpur) to a year ahead. */
export function accessError(date: string, today: string, t = EN.t): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return t("A date");
  if (isBefore(date, today)) return t("Today or later");
  if (isAfter(date, addDays(today, ACCESS_MAX_DAYS))) return t("At most a year ahead");
  return undefined;
}

