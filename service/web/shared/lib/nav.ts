import type { IconName } from "@ac/web/components/Icon";
import { translate, type Display, type Locale } from "@ac/web/lib/i18n";

const AC_PROJECT = "AC Project";
const CONTRACTOR_2 = "contractor";
const TECHNICIAN = "technician";
const TECHNICIAN_2 = "/technician";

export type Role = "client" | "admin" | "contractor" | "technician";

interface NavItem { href: string; label: string; icon: IconName; badge?: string; match?: string[] }
/** The shell in API mode (lib/shell.ts, IR241): the signed-in user, the membership's organization, the sidebar badge
counts by href and the user's display language and time zone (IR258, IR259). The demo keeps the fixed scope, chip
and badges below. */
/** locked: the menu items whose whole screen needs an access the role lacks (UI/UX loop R55) */
export interface ShellLive { user: string; organization: string; badges: Record<string, number>; display: Display; locked?: string[]; csrf?: string }

const ASSET_READ = "asset.read";
/** The HQ screens that show only “your role needs …” without these permissions: all of `all`, or one of `any`. They
mirror each page's gate — its withAccess list or NeedsAccess check — so keep them in step with the pages. */
const NAV_ACCESS: Readonly<Record<string, { all?: readonly string[]; any?: readonly string[] }>> = {
  "/admin": { all: ["dashboard.read"] },
  "/admin/units": { all: [ASSET_READ] },
  "/admin/settings/access": { all: ["identity.read", ASSET_READ] },
  "/admin/devices": { all: ["device.read"] },
  "/admin/alerts": { all: ["alert.read", ASSET_READ, "alert.policy.read"] },
  "/admin/jobs": { all: ["job.read", ASSET_READ] },
  "/admin/billing/contracts": { all: ["contract.read", ASSET_READ] },
  "/admin/billing": { all: ["billing.read", ASSET_READ] },
  "/admin/restrictions": { any: ["restriction.read", "restriction.write", "restriction.override"] },
  "/admin/settings/automation": { all: ["automation.policy.read", ASSET_READ, "device.read"] },
  "/admin/energy": { all: ["energy.read", ASSET_READ] },
  "/admin/mrv": { all: ["mrv.read"] },
  "/admin/offsets": { all: ["offset.read"] },
  "/admin/audit": { all: ["audit.read"] },
};
/** The menu hrefs this caller cannot open, for a lock on them in the sidebar. */
export function lockedNav(perms: ReadonlySet<string>): string[] {
  const lacks = (p: string) => !perms.has(p);
  return Object.entries(NAV_ACCESS).filter(([, need]) => (need.all ?? []).some((p) => lacks(p)) || (!!need.any && need.any.every((p) => lacks(p)))).map(([href]) => href);
}

export interface RoleConfig {
  role: Role;
  base: string;
  app: string;
  sub: string;
  scope: string;
  chip: string;
  nav: NavItem[];
  loginTitle: string; // the service name on its sign-in page (Figma Login frames)
  loginSub: string;
}

export const ROLES: Record<Role, RoleConfig> = {
  client: {
    role: "client",
    base: "/customer",
    app: AC_PROJECT,
    sub: "Customer app",
    scope: "CUSTOMER-A",
    chip: "Client — customer-a",
    loginTitle: "Client",
    loginSub: "Sign in to manage your units and account",
    nav: [
      { href: "/customer", label: "Overview", icon: "overview" },
      { href: "/customer/properties", label: "Units & locations", icon: "units", match: ["/customer/units"] },
      { href: "/customer/automations", label: "Automations & schedules", icon: "automations" },
      { href: "/customer/energy", label: "Energy & cost", icon: "energy" },
      { href: "/customer/air-quality", label: "Air quality", icon: "airQuality" },
      { href: "/customer/alerts", label: "Alerts", icon: "alerts", badge: "2" },
      { href: "/customer/maintenance", label: "Maintenance", icon: "maintenance" },
      { href: "/customer/payments", label: "Contracts & payments", icon: "billing" },
    ],
  },
  contractor: {
    role: CONTRACTOR_2,
    base: "/partner",
    app: AC_PROJECT,
    sub: "Partner portal",
    scope: "CONTRACTOR-A",
    chip: "Contractor — contractor-a",
    loginTitle: "Partner",
    loginSub: "Sign in to manage jobs and your technicians",
    nav: [
      { href: "/partner", label: "Overview", icon: "overview" },
      { href: "/partner/jobs", label: "Jobs", icon: "jobs", badge: "1", match: ["/partner/units"] }, // a job's unit (IR490)
      { href: "/partner/schedule", label: "Schedule & assignments", icon: "schedule" },
      { href: "/partner/team", label: "Team & capacity", icon: "team" },
      { href: "/partner/history", label: "Job history", icon: "history" },
      { href: "/partner/payouts", label: "Payouts", icon: "payouts" },
    ],
  },
  technician: {
    role: TECHNICIAN,
    base: TECHNICIAN_2,
    app: AC_PROJECT,
    sub: "Technician",
    scope: "TECH-EXTERNAL-A",
    chip: "Technician — tech-external-a",
    loginTitle: "Technician",
    loginSub: "Sign in to view assigned jobs and devices",
    nav: [
      { href: TECHNICIAN_2, label: "Overview", icon: "overview" },
      { href: "/technician?tab=all", label: "Assigned jobs", icon: "jobs", match: ["/technician/jobs", "/technician/units"] }, // a job and its unit (IR490)
      { href: "/technician/devices", label: "Devices", icon: "devices" },
    ],
  },
  admin: {
    role: "admin",
    base: "/admin",
    app: AC_PROJECT,
    sub: "HQ Admin",
    scope: "HQ TENANT",
    chip: "Admin — hq-operator",
    loginTitle: "Admin",
    loginSub: "Sign in to manage customers, contracts, and access",
    nav: [
      { href: "/admin", label: "Overview", icon: "overview" },
      { href: "/admin/units", label: "Customers & units", icon: "customers" },
      { href: "/admin/settings/access", label: "Access & roles", icon: "access" },
      { href: "/admin/devices", label: "Devices & models", icon: "devices" },
      // the alerts first (the policies are a tab of the same page), the same name as the customer app's (IR904)
      { href: "/admin/alerts", label: "Alerts", icon: "alertPolicies", badge: "1" },
      { href: "/admin/jobs", label: "Maintenance jobs", icon: "maintenance" },
      { href: "/admin/billing/contracts", label: "Contracts", icon: "contracts" },
      { href: "/admin/billing", label: "Billing", icon: "billing" },
      { href: "/admin/restrictions", label: "Restrictions", icon: "restrictions" },
      { href: "/admin/settings/automation", label: "Automation policies", icon: "automations" },
      { href: "/admin/energy", label: "Energy analysis", icon: "energy" },
      { href: "/admin/mrv", label: "MRV", icon: "mrv" },
      { href: "/admin/offsets", label: "Offsets", icon: "offsets" },
      { href: "/admin/audit", label: "Audit", icon: "audit" },
    ],
  },
};

/** roleConfig is the configuration of a role. */
export function roleConfig(role: Role): RoleConfig {
  switch (role) {
    case "client": { return ROLES.client; }
    case CONTRACTOR_2: { return ROLES.contractor; }
    case TECHNICIAN: { return ROLES.technician; }
    case "admin": { return ROLES.admin; }
  }
}

export const ROLE_KEY = "ac-role";
// each role's path prefix, in the order they are tried
const ROLE_PREFIX: [string, Role][] = [["/customer", "client"], ["/partner", CONTRACTOR_2], [TECHNICIAN_2, TECHNICIAN], ["/admin", "admin"]];
/** A stored or sent role name that is one of the four roles. */
export const isRole = (v: string): v is Role => Object.hasOwn(ROLES, v);
export const roleFromPath = (p: string): Role | null => ROLE_PREFIX.find(([prefix]) => p.startsWith(prefix))?.[1] ?? null;

/** The shared pages every role's shell lists below its menu (FR-X01, FR-X07). */
export const SHARED_PAGES = [
  { href: "/notifications", label: "Notifications" },
  { href: "/settings/preferences", label: "Preferences" },
] as const;

/** The English name of the page at `pathname` in a role's app, for the shell header and the document title (WCAG 2.4.2,
IR490): a shared page, Users, Demo controls, or the menu item whose href (or match) is the longest prefix of the path;
null off the menu (sign-in). */
export function pageLabel(role: Role, pathname: string): string | null {
  const shared = SHARED_PAGES.find((s) => pathname === s.href);
  if (shared) return shared.label;
  if (pathname === "/customer/users" || pathname === "/partner/users") return "Users";
  if (pathname === "/customer/installations") return "Installations";
  if (pathname === "/demo") return "Demo controls";
  const { base, nav } = roleConfig(role);
  const score = (href: string, match?: string[]) => {
    const hits = [href, ...(match ?? [])].filter((h) => (h === base ? pathname === h : pathname === h || pathname.startsWith(h + "/")));
    return hits.length > 0 ? Math.max(...hits.map((h) => h.length)) : 0;
  };
  const best = Math.max(0, ...nav.map((i) => score(i.href, i.match)));
  return best ? (nav.find((i) => score(i.href, i.match) === best)?.label ?? null) : null;
}

/** The document title in the display language: "<page> — AC Project", or the app's name off the menu. */
export function documentTitle(role: Role, pathname: string, locale: Locale): string {
  const { app, sub } = roleConfig(role);
  const label = pageLabel(role, pathname);
  return label ? `${translate(locale, label)} — ${app}` : `${app} — ${translate(locale, sub)}`;
}
