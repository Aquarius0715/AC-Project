"use client";
const NEW_POLICY_FOR = "New policy for {name}";
const ADD_PROPERTY = "Add property";
const VERSION_V = "version {v}";
const DEFAULT_ALERT = "default_alert";
const REASON_REQUIRED = "Reason · required";
const MAINTENANCE_CONTRACT = "Maintenance contract";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge, Banner, Btn, Card, Check, Choice, ConnBadge, cx, DataTable, EmptyState, Field, Input, Kpi, LinkButton, Modal, Page, PowerBadge, Search, SearchSelect, Select, SummaryList, Tabs, Textarea, TextLink, Toggle, ActionMenu, Plain } from "@ac/web/components/ui";
import { useI18n, useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { oneOf } from "@ac/web/lib/oneOf";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { UnitHitList } from "./unit-hits";
import { ExplainCard } from "@ac/web/components/ExplainCard";
import { showTime, type T, textOf } from "@ac/web/lib/i18n";
import {
  autoMapping, changedFields, connections, contractFilters, contractMatch, coverageCsv, coverageMatch, csvShape, customerDraft, customerErrors, customerMatch, errorReportCsv, flatten,
  importFields, importMessage, importPlace, importTemplate, inviteError, nameError, powerStates, profileLabel, profiles, propertyDraft, propertyErrors, propertyInput, reasonError,
  relocates, selectionId, unitDraft, unitErrors, unitHits, unitInput, coverageStatuses, withinDays, type UnitHit,
  type ApiImportPreview, type ApiUnitDetail, type ApiUnitImport, type ClaimCandidate, type ClientUserRow, type Connection, type ContractFilter, type CoverageFilter,
  type CoverageRow, type coverageKpis, type CustomerDraft, type CustomerRow, type PolicyLine, type PowerState, type Profile, type PropertyDraft, type RuleLine, type Scope,
  type Selection, type TreeProperty, type TreeSpace, type UnitDraft, type UnitRow, type registerKpis,
} from "@ac/web/lib/assets";
import { nameError as personNameError } from "@ac/web/lib/partnerUsers";
import type { Metric } from "@ac/web/lib/devices";
import { amount } from "@ac/web/lib/energy";
import { typeLabel } from "@ac/web/lib/partnerJobDetail";
import { type NewUnitDevice, archiveLocation, archiveUnit, createCustomer, deleteCustomer, deleteUnit, importCommit, importPreview, importUndo, inviteClientUser, previewPasswordReset, recordWarrantyClaim, removeClientUser, resendInvite, saveProperty, saveSpace, searchAddress, saveUnit, saveUnitWithDevice, setDefaultRule, setUnitPolicies, updateClientUser, updateCustomer, signOutEverywhere } from "../actions";
import { NewUnitDeviceSection, UnitDevicePanel, type UnitDevice } from "./unit-device";
import { LocationPicker, PinMap } from "@ac/web/components/LocationPicker";
import type { MapConfig } from "@ac/web/lib/mapConfig";
import { DEFAULT_GEOFENCE_RADIUS, parseRadius, showPoint } from "@ac/web/lib/geoPoint";
import { Icon, type IconName } from "@ac/web/components/Icon";
import { NeedsAccess } from "@ac/web/components/NeedsAccess";
import { ForceDeleteField, forceReady, noForce } from "@ac/web/components/DeleteDialog";
import { entryOf, lookup } from "@ac/web/lib/lookup";

export interface UnitLive {
  u: ApiUnitDetail; path: string; model: string; device: UnitDevice | null; deviceKnown: boolean;
  attached: { id: string; kind: "default_alert" | "alert"; name: string; type: string; condition: string; madeBy: string; on: string }[];
  blockers: { label: string; href: string | null }[] | null; archivedNote: string | null; seen: string | null;
  explains: boolean; // the AI explanation is offered (IR1064)
}
export interface CustomerLive {
  row: CustomerRow; tab: "overview" | "users" | "policies"; users: ClientUserRow[]; tree: TreeProperty[]; selection: Selection | null; places: { propertyId: string; spaceId: string; label: string }[];
  models: { id: string; label: string }[]; iotModels: { id: string; label: string; sensors: Metric[] }[]; canRegisterDevice: boolean; perProperty: string; alertsSub: string | null; filter: { powerState?: PowerState; connections: Connection[]; search: string };
  total: number; units: UnitRow[]; lastEdit: string | null; policies: PolicyLine[] | null; rules: { policyId: string; items: RuleLine[] } | null;
  canRules: boolean; canAttach: boolean; unit?: UnitLive; unitMissing?: boolean;
}
interface WarrantyLive { rows: CoverageRow[]; kpis: ReturnType<typeof coverageKpis>; customers: { id: string; name: string }[]; claims: ClaimCandidate[] | null; canClaim: boolean }
export interface UnitsLive {
  now: string; todayKL: string; canWrite: boolean; canForce: boolean; standingKnown: boolean; rows: CustomerRow[]; kpis: ReturnType<typeof registerKpis>; search: string; missing: boolean;
  /** every live AC with its customer and place, for the search by AC or room name (IR912) */
  unitIndex: UnitHit[];
  top: "customers" | "warranty"; activeCustomers: { id: string; name: string }[]; coverageAttention: number | null; warranty?: WarrantyLive | null; customer?: CustomerLive;
  /** the property pin's map and address search (DEC-109) */
  map: MapConfig;
}
type Nav = ReturnType<typeof useUrlPatch>;
type Run = ReturnType<typeof useAction>[1];

const scopes: Scope[] = ["indoor", "outdoor", "electrical"];
const kindLabel: Record<string, string> = { home: "Home", office: "Office", floor: "Floor", area: "Area", room: "Room", space: "Space" };
const kindAddLabel: Record<TreeSpace["kind"], string> = { floor: "Add floor", area: "Add area", room: "Add room", space: "Add space" };
const kindDeleteLabel: Record<TreeSpace["kind"], string> = { floor: "Delete floor", area: "Delete area", room: "Delete room", space: "Delete space" };
const powerLabel: Record<PowerState, string> = { on: "Running", off: "Stopped", unknown: "Unknown" };
const connLabel: Record<Connection, string> = { online: "Online", offline: "Offline", unknown: "Unknown", connecting: "Connecting", error: "Error" };
const scopeLabel: Record<Scope, string> = { indoor: "indoor", outdoor: "outdoor", electrical: "electrical" };
/** “1 unit” / “3 units” in the display language: the singular and the plural key of one count. */
const count = (t: T, n: number, one: string, many: string) => t(n === 1 ? one : many, { n });
/** A customer row's contract line: the restriction (its state), the overdue invoices, or none; and where it links. */
function standingLine(s: CustomerRow["standing"], customerId: string, t: T): { sub: string; href?: string; link?: string } {
  const r = s?.restriction;
  if (r) {
    return r.state === "active" ? { sub: t("Restriction active") }
      : { sub: t("Restriction {state}", { state: t(r.state.replace("_", " ")) }), href: `/admin/restrictions?restrictionId=${r.id}`, link: t("View restriction") };
  }
  return s?.overdue ? { sub: count(t, s.overdue, "1 invoice overdue", "{n} invoices overdue"), href: `/admin/billing?customerId=${customerId}&overdueOnly=true`, link: t("View invoices") }
    : { sub: t("no overdue invoice") };
}
const POWER_STATE = new Map<string, "running" | "stopped">([["on", "running"], ["off", "stopped"]]);
const USER_TONE = new Map<string, "ok" | "warn">([["active", "ok"], ["invited", "warn"]]);
const USER_STATUS = new Map([["active", "Active"], ["invited", "Not signed in yet"]]);
const RESULT_TONE = new Map<string, "ok" | "warn">([["ready", "ok"], ["warning", "warn"]]);
const units = (t: T, n: number) => count(t, n, "1 unit", "{n} units");
const clearUnit = { unitId: null };

/** Customers & units (FR-A02) in API mode: the register, then one customer's location tree, units and unit edit. The
customer, location, unit and unit filters live in the URL; every write is a Server Action and re-renders the page.
Texts in the display language; the first render's times come formatted from the page (IR293). */
export function UnitsView({ live }: Readonly<{ live: UnitsLive | null }>) {
  if (!live) return <NeedsAccess what="Customers & units" permission="asset.read" />; // as every HQ page says it (IR582)
  return live.customer ? <CustomerScreen live={live} c={live.customer} /> : <CustomerList live={live} />;
}

// ---- the register ----

function CustomerList({ live }: Readonly<{ live: UnitsLive }>) {
  const t = useT();
  const nav = useUrlPatch();
  const [pending, run] = useAction();
  const [q, setQ] = useState(live.search);
  const [status, setStatus] = useState<"active" | "all">("active");
  const [contract, setContract] = useState<ContractFilter>("all");
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const rows = live.rows.filter((r) => (status === "all" || r.status === "active") && contractMatch(contract, r) && customerMatch(r, q));
  const k = live.kpis;
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={live.top} onChange={(v) => { nav({ tab: v === "warranty" ? "warranty" : null }); }} tabs={[
          { id: "customers" as const, label: t("Customers & units"), count: k.customers },
          { id: "warranty" as const, label: t("Warranty & coverage"), count: live.coverageAttention ?? "—" },
        ]} />
        {live.canWrite && live.top === "customers" && <Btn size="sm" onClick={() => { setImporting(true); }}><Icon name="upload" />{t("Import CSV")}</Btn>}
      </div>
      {live.top === "warranty" ? <WarrantyTab live={live} /> : <>
      {live.missing && <Banner tone="warn">{t("This customer no longer exists or is outside your scope — showing the register.")}</Banner>}
      <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>
        <Kpi label={t("Customers")} value={k.customers} sub={k.inactive ? t("+{n} inactive (not counted)", { n: k.inactive }) : t("all active")} />
        <Kpi label={t("Properties")} value={k.properties} sub={k.propertyNames} />
        <Kpi label={t("Units")} value={k.units} sub={k.power} />
        <Kpi label={t("Needs attention")} value={k.attention} tone={k.attention ? "warn" : undefined}
          badge={live.standingKnown && k.attention > 0 && <Plain type="button" touch className="text-xs font-semibold text-primary hover:underline" aria-pressed={contract === "attention"} onClick={() => { setContract(contract === "attention" ? "all" : "attention"); }}>{t(contract === "attention" ? "Clear filter" : "Show these")}</Plain>}
          sub={t(live.standingKnown ? "overdue billing / restriction / open alert" : "open alerts (billing needs “View billing”)")} />
      </div>
      <Card title={t("Customers")} sub={t("Select a customer to manage its properties, spaces and units")} action={live.canWrite && <Btn size="sm" variant="primary" onClick={() => { setOpen(true); }}><Icon name="add" /> {t("New customer")}</Btn>}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="min-w-[220px] flex-1 sm:max-w-sm"><Search placeholder={t("Search customer, property, AC or room…")} value={q} onChange={setQ} /></div>
          <Select aria-label={t("Status")} className="w-auto" value={status} onChange={(e) => { setStatus(oneOf(["active", "all"] as const, e.target.value, status)); }}><option value="active">{t("Status: Active")}</option><option value="all">{t("Status: All")}</option></Select>
          {live.standingKnown && (
            <Select aria-label={t("Contract")} className="w-auto" value={contract} onChange={(e) => { setContract(oneOf(contractFilters, e.target.value, contract)); }}>
              <option value="all">{t("Contract: All")}</option><option value="attention">{t("Needs attention")}</option><option value="overdue">{t("Overdue")}</option><option value="restricted">{t("Restriction")}</option><option value="good">{t("Good standing")}</option><option value="none">{t("No contract")}</option>
            </Select>
          )}
        </div>
        <UnitHitList index={live.unitIndex} q={q} />
        {live.rows.length === 0 && <EmptyState title={t("No customers yet")}>{t(live.canWrite ? "Create the first customer, then add its properties and units." : "Customers appear here once HQ registers them.")}</EmptyState>}
        {/* a search that matches only ACs said "No data" under them, as if nothing had matched (IR914) */}
        {live.rows.length > 0 && rows.length === 0 && <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[13px] text-muted-foreground">{t(unitHits(live.unitIndex, q).total > 0 ? "No customer matches — the matching ACs are listed above." : "No customer matches the search and filters.")}</p>}
        {rows.length > 0 && (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => { nav({ customerId: r.id, tab: null, locationId: null, unitId: null, powerState: null, connections: null, search: null }); }} cols={[
            { key: "c", label: t("Customer"), render: (r) => <><b>{r.name}</b><div className="text-xs text-muted-foreground">{r.billingName && r.billingName !== r.name ? t("billed as {name} · {id}", { name: r.billingName, id: r.id.slice(0, 8) }) : r.id.slice(0, 8)}</div></> },
            { key: "s", label: t("Status"), render: (r) => <Badge tone={r.status === "active" ? "ok" : "unknown"}>{t(r.status === "active" ? "Active" : "Inactive")}</Badge> },
            { key: "p", label: t("Properties"), render: (r) => r.properties, hideBelow: "sm" },
            { key: "u", label: t("Units"), render: (r) => r.units },
            { key: "o", label: t("Operation"), render: (r) => r.operation, hideBelow: "md" },
            { key: "a", label: t("Alerts"), render: (r) => (r.status === "inactive" ? "—" : r.alerts), hideBelow: "md" },
            ...(live.standingKnown ? [{ key: "k", label: t("Contract"), render: (r: CustomerRow) => <div className="flex flex-wrap gap-1">{r.marks.map((m) => <Badge key={m.label} tone={m.tone} icon={m.icon}>{m.label}</Badge>)}</div>, hideBelow: "md" as const }] : []),
            { key: "x", label: "", render: () => <span className="text-muted-foreground"><Icon name="chevronRight" /></span> },
          ]} />
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">{t("{n} of {total} · sorted by name · Inactive customers appear only with Status: All and are not counted. Deleted (archived) locations and units never appear in lists, summaries or totals.", { n: rows.length, total: live.rows.length })}</p>
      </Card>
      </>}
      {importing && <ImportWizard live={live} onClose={() => { setImporting(false); }} />}
      {open && <CustomerModal pending={pending} onClose={() => { setOpen(false); }} onSave={(d) => { run(() => createCustomer({ billingName: d.billingName, name: d.name, serviceProfile: d.profile, status: d.status }), t("Customer “{name}” created — add a property next", { name: d.name.trim() }), (id) => { setOpen(false); nav({ customerId: id, tab: null, search: null }); }); }} />}
    </Page>
  );
}

function CustomerModal({ row, pending, onClose, onSave }: Readonly<{ row?: CustomerRow; pending: boolean; onClose: () => void; onSave: (d: CustomerDraft) => void }>) {
  const t = useT();
  const [d, setD] = useState<CustomerDraft>(customerDraft(row));
  const [tried, setTried] = useState(false);
  const e = customerErrors(d, t);
  const fieldError = (k: string) => (tried ? e[k] : undefined);
  const save = () => { setTried(true); if (Object.keys(e).length === 0) onSave(d); };
  return (
    <Modal open onClose={onClose} title={row ? t("Edit {name}", { name: row.name }) : t("New customer")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={save}>{t(row ? "Save customer" : "Create customer")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Billing name · required")} hint={t("1–120 characters. Two customers cannot share a billing name.")} error={fieldError("billingName")}><Input value={d.billingName} onChange={(x) => { setD({ ...d, billingName: x.target.value }); }} /></Field>
        <Field label={t("Customer display name · required")} hint={t("1–120 characters")} error={fieldError("name")}><Input value={d.name} onChange={(x) => { setD({ ...d, name: x.target.value }); }} /></Field>
        <Field label={t("Service profile · required")}><Choice value={d.profile} onChange={(v: Profile) => { setD({ ...d, profile: v }); }} options={profiles.map((p) => ({ id: p, label: t(profileLabel[p]) }))} /></Field>
        <Field label={t("Status")} hint={t(row ? "A customer that still has units, contracts or open jobs cannot be deactivated." : "Inactive customers cannot get new units.")}>
          <Select value={d.status} onChange={(x) => { setD({ ...d, status: oneOf(["active", "inactive"] as const, x.target.value, d.status) }); }}><option value="active">{t("Active")}</option><option value="inactive">{t("Inactive")}</option></Select>
        </Field>
        {!row && <p className="text-[11px] text-muted-foreground">{t("Next step: add a property (home or office) for this customer.")}</p>}
      </div>
    </Modal>
  );
}

// ---- one customer ----

type ModalState =
  | null | { kind: "customer" } | { kind: "deleteCustomer" } | { kind: "property"; p?: TreeProperty } | { kind: "space"; propertyId: string; parentSpaceId: string | null; spaceKind: TreeSpace["kind"] }
  // a location is a property or a space, never both
  | { kind: "rename" | "archive"; p: TreeProperty; s?: undefined } | { kind: "rename" | "archive"; p?: undefined; s: TreeSpace } | { kind: "unit"; propertyId: string; spaceId: string };

function CustomerScreen({ live, c }: Readonly<{ live: UnitsLive; c: CustomerLive }>) {
  const t = useT();
  const nav = useUrlPatch();
  const [pending, run] = useAction();
  const [m, setM] = useState<ModalState>(null);
  const close = () => { setM(null); };
  const r = c.row;
  const s = r.standing;
  const canWrite = live.canWrite;
  const sel = c.selection;
  const selId = selectionId(sel);
  // one New unit in view: the header's only where the units card (which has its own) is not shown, and never next to the
  // Users or Alert policies tab's own primary action (UI/UX loop R100)
  const isUnitsTab = c.tab !== "policies" && c.tab !== "users";
  const isHeaderNewUnit = isUnitsTab && (Boolean(c.unit) || !sel);
  const addUnitHere = () => { setM({ kind: "unit", propertyId: sel?.property.id ?? c.tree[0]?.id ?? "", spaceId: sel?.kind === "space" ? sel.space.id : "" }); };
  const unitsTotal = c.tree.reduce((n, p) => n + p.units, 0);
  return (
    <Page>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Plain touch type="button" className="font-semibold text-primary" onClick={() => { nav({ customerId: null, tab: null, locationId: null, propertyId: null, unitId: null, powerState: null, connections: null, search: null }); }}><Icon name="chevronLeft" /> {t("Customers")}</Plain>
        <span className="text-muted-foreground">/ {r.name}{c.unit ? ` / ${c.unit.u.displayName}` : ""}</span>
        {r.marks.map((x) => <Badge key={x.label} tone={x.tone} icon={x.icon}>{x.label}</Badge>)}
        {/* the actions wrap at phone width: three in Malay are wider than 360 px (IR730) */}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {canWrite && <Btn size="sm" onClick={() => { setM({ kind: "customer" }); }}>{t("Edit customer")}</Btn>}
          {/* a customer with units is refused even with force (Units … still stop it): off up front, with the reason (UI/UX loop R134) */}
          {canWrite && <Btn size="sm" variant="danger" disabled={r.units > 0} onClick={() => { setM({ kind: "deleteCustomer" }); }}>{t("Delete customer…")}</Btn>}
          {canWrite && r.units > 0 && <span className="self-center text-xs text-muted-foreground">{t("Has units — a customer with units cannot be deleted")}</span>}
          {canWrite && r.status === "active" && c.tree.length > 0 && isHeaderNewUnit && <Btn size="sm" variant="primary" onClick={addUnitHere}><Icon name="add" /> {t("New unit")}</Btn>}
        </div>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <div aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft font-bold text-primary">{r.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><b className="text-base">{r.name}</b><Badge tone={r.status === "active" ? "ok" : "unknown"}>{t(r.status === "active" ? "Active" : "Inactive")}</Badge></div>
            <div className="text-xs text-muted-foreground">{r.billingName} · {t("customer since {month}", { month: r.since })} · {t(profileLabel[r.profile])}</div>
          </div>
          {s && <div className="text-xs text-muted-foreground">{s.contracts ? t("Plan: {plans} · {units} under contract", { plans: s.plans.map((p) => t(profileLabel[p])).join(", "), units: units(t, s.contractUnits) }) : t("No current contract")}</div>}
        </div>
      </Card>
      <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>
        <Kpi label={t("Units")} value={unitsTotal} sub={c.perProperty} />
        <Kpi label={t("Operation")} value={r.operation} sub={t("Running {on} / known {known}", { on: r.running, known: r.known })} />
        <Kpi label={t("Open alerts")} value={r.alerts} tone={r.alerts ? "warn" : undefined} sub={c.alertsSub ?? t("severity needs “View alerts”")} href="/admin/alerts" link={t("Alerts")} />
        {s ? <Kpi label={t("Overdue billing")} value={s.overdueAmount ?? t("None")} tone={s.overdue ? "crit" : undefined}
          {...standingLine(s, r.id, t)} />
          : <Kpi label={t("Overdue billing")} value="—" sub={t("needs “View billing”")} />}
      </div>
      <Tabs value={c.tab} onChange={(v) => { nav({ tab: v === "overview" ? null : v, unitId: null }); }} tabs={[
        { id: "overview" as const, label: t("Units & locations"), count: unitsTotal }, { id: "users" as const, label: t("Users"), count: c.users.length },
        { id: "policies" as const, label: t("Alert policies"), count: c.policies?.length ?? "—" },
      ]} />
      {c.tab === "policies" && <PoliciesTab c={c} run={run} pending={pending} />}{c.tab === "users" && <UsersTab live={live} c={c} run={run} pending={pending} />}{c.tab !== "policies" && c.tab !== "users" && (
        <div className="split-rev">
          <Card title={t("Locations")} action={canWrite && <Btn size="sm" onClick={() => { setM({ kind: "property" }); }}><Icon name="add" /> {t(ADD_PROPERTY)}</Btn>} className="self-start">
            {c.tree.length === 0 ? <EmptyState title={t("No properties yet")}>{t(canWrite ? "Add the customer’s home or office first." : "HQ has not registered a property yet.")}</EmptyState> : (
              <div className="flex flex-col gap-0.5">
                {c.tree.map((p) => (
                  <div key={p.id}>
                    <Node depth={0} selected={selId === p.id} onClick={() => { nav({ locationId: p.id, ...clearUnit }); }} icon="home" name={p.name} meta={`${(textOf(kindLabel, p.kind, t) ?? p.kind)} · ${units(t, p.units)}`}
                      menu={canWrite && <LocationMenu onRename={() => { setM({ kind: "rename", p }); }} onDelete={() => { setM({ kind: "archive", p }); }} />} />
                    {p.spaces.map((x) => <SpaceNode key={x.id} s={x} depth={1} selId={selId} nav={nav} canWrite={canWrite} setM={setM} />)}
                    {p.unassigned > 0 && <Node depth={1} selected={selId === `unassigned:${p.id}`} onClick={() => { nav({ locationId: `unassigned:${p.id}`, ...clearUnit }); }} icon="dot" name={t("Unassigned")} meta={units(t, p.unassigned)} />}
                    {canWrite && <AddLink depth={1} onClick={() => { setM({ kind: "space", propertyId: p.id, parentSpaceId: null, spaceKind: p.kind === "office" ? "area" : "floor" }); }}><Icon name="add" /> {t(p.kind === "office" ? "Add floor / area" : "Add floor")}</AddLink>}
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground"><Icon name="more" /> {t("on any location: Rename · Delete. Delete is blocked while it still contains locations or units.")}</p>
          </Card>
          <div className="flex min-w-0 flex-col gap-4">
            {c.unitMissing && <Banner tone="warn" action={<Btn size="sm" onClick={() => { nav(clearUnit); }}>{t("Close")}</Btn>}>{t("This unit no longer exists or belongs to another customer.")}</Banner>}
            {c.unit ? <UnitEdit key={c.unit.u.id} live={live} c={c} x={c.unit} nav={nav} run={run} pending={pending} /> : sel && <>
              <LocationCard mapStyle={live.map.styleUrl} c={c} sel={sel} canWrite={canWrite} active={r.status === "active"} setM={setM} />
              <UnitsCard key={selId} c={c} sel={sel} nav={nav} canWrite={canWrite && r.status === "active"} onNew={addUnitHere} />
            </>}
          </div>
        </div>
      )}
      {m?.kind === "customer" && <CustomerModal row={r} pending={pending} onClose={close} onSave={(d) => { run(() => updateCustomer(r.id, r.version, { id: r.orgId, version: r.orgVersion ?? 1, name: r.billingName, status: r.orgStatus }, { billingName: d.billingName, name: d.name, serviceProfile: d.profile, status: d.status }), t("Customer saved"), close); }} />}
      {m?.kind === "deleteCustomer" && <DeleteCustomerModal name={r.name} canForce={live.canForce} pending={pending} onClose={close}
        onSave={(reason, force) => { run(() => deleteCustomer(r.id, r.version, { id: r.orgId, version: r.orgVersion ?? 1 }, reason, force), t("Customer deleted"), () => { close(); nav({ customerId: null, tab: null, locationId: null, propertyId: null, unitId: null, powerState: null, connections: null, search: null }); }); }} />}
      {m?.kind === "property" && <PropertyModal map={live.map} p={m.p} pending={pending} onClose={close} onSave={(d) => { run(() => saveProperty(propertyInput(d, r.orgId, m.p?.id), m.p?.version), t(m.p ? "Property saved" : "Property added"), (id) => { close(); nav({ locationId: id, ...clearUnit }); }); }} />}
      {m?.kind === "space" && <SpaceModal c={c} init={m} pending={pending} onClose={close} onSave={(x) => { run(() => saveSpace(x), t("{kind} “{name}” added", { kind: (textOf(kindLabel, x.kind, t) ?? x.kind), name: x.name }), (id) => { close(); nav({ locationId: id, ...clearUnit }); }); }} />}
      {m?.kind === "rename" && <RenameModal name={m.p?.name ?? m.s?.name ?? ""} where={m.p ? t("{kind} · property", { kind: (textOf(kindLabel, m.p.kind, t) ?? m.p.kind) }) : (textOf(kindLabel, m.s.kind, t) ?? m.s.kind)} pending={pending} onClose={close}
        onSave={(name) => {
          run(() => {
            return (m.p ? saveProperty(propertyInput({ ...propertyDraft(m.p), name }, r.orgId, m.p.id), m.p.version)
              : saveSpace({ id: m.s.id, propertyId: m.s.propertyId, parentSpaceId: m.s.parentSpaceId, kind: m.s.kind, name: name.trim() }, m.s.version));
          }, t("Name saved"), close);
        }} />}
      {m?.kind === "archive" && <ArchiveLocationModal p={m.p} s={m.s} pending={pending} onClose={close}
        onSave={(reason) => { run(() => archiveLocation(m.p ? "property" : "space", m.p ? m.p.id : m.s.id, m.p ? m.p.version : m.s.version, reason), t("Location deleted — its history stays in the audit log"), () => { close(); nav({ locationId: null, ...clearUnit }); }); }} />}
      {m?.kind === "unit" && <NewUnitModal live={live} c={c} init={m} pending={pending} onClose={close}
        onSave={(d, device) => {
          if (!device) { run(() => saveUnit(unitInput(d, r.orgId)), t("Unit “{name}” registered", { name: d.displayName.trim() }), (id) => { close(); nav({ locationId: d.spaceId || d.propertyId, unitId: id }); }); return; }
          run(() => saveUnitWithDevice(unitInput(d, r.orgId), device), (x) => (x.deviceError ? t("Unit “{name}” registered, but its device was not connected: {reason} — connect it from the unit’s page", { name: d.displayName.trim(), reason: x.deviceError }) : t("Unit “{name}” registered with its device", { name: d.displayName.trim() })), (x) => { close(); nav({ locationId: d.spaceId || d.propertyId, unitId: x.id }); });
        }} />}
    </Page>
  );
}

function Node({ depth, selected, onClick, icon, name, meta, menu }: Readonly<{ depth: number; selected: boolean; onClick: () => void; icon: IconName; name: string; meta: string; menu?: React.ReactNode }>) {
  return (
    <div className={cx("flex items-center gap-1 rounded-lg pr-1", selected ? "bg-primary-soft/60" : "hover:bg-surface2/70")} style={{ paddingLeft: depth * 14 }}>
      <Plain type="button" onClick={onClick} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[13px]">
        <Icon name={icon} className="text-muted-foreground" /><b className="truncate">{name}</b><span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{meta}</span>
      </Plain>
      {menu}
    </div>
  );
}
function SpaceNode({ s, depth, selId, nav, canWrite, setM }: Readonly<{ s: TreeSpace; depth: number; selId: string; nav: Nav; canWrite: boolean; setM: (m: ModalState) => void }>) {
  const t = useT();
  const isContainer = s.kind === "floor" || s.kind === "area";
  return (
    <>
      <Node depth={depth} selected={selId === s.id} onClick={() => { nav({ locationId: s.id, ...clearUnit }); }} icon={s.children.length > 0 ? "chevronDown" : "chevronRight"} name={s.name}
        meta={`${(textOf(kindLabel, s.kind, t) ?? s.kind)}${s.units ? ` · ${String(s.units)}` : ""}`} menu={canWrite && <LocationMenu onRename={() => { setM({ kind: "rename", s }); }} onDelete={() => { setM({ kind: "archive", s }); }} />} />
      {s.children.map((x) => <SpaceNode key={x.id} s={x} depth={depth + 1} selId={selId} nav={nav} canWrite={canWrite} setM={setM} />)}
      {canWrite && isContainer && <AddLink depth={depth + 1} onClick={() => { setM({ kind: "space", propertyId: s.propertyId, parentSpaceId: s.id, spaceKind: "room" }); }}><Icon name="add" /> {t("Add room")}</AddLink>}
    </>
  );
}
const AddLink = ({ depth, onClick, children }: { depth: number; onClick: () => void; children: React.ReactNode }) => (
    <Plain touch type="button" onClick={onClick} className="block py-1 text-left text-[12px] font-semibold text-primary pointer-coarse:justify-start" style={{ paddingLeft: depth * 14 + 8 }}>{children}</Plain>
  );
function LocationMenu({ onRename, onDelete }: Readonly<{ onRename: () => void; onDelete: () => void }>) {
  const t = useT();
  return (
    <ActionMenu label={t("Location actions")} onChoose={(v) => { new Map([["rename", onRename], ["delete", onDelete]]).get(v)?.(); }}>
      <option value="rename">{t("Rename")}</option><option value="delete">{t("Delete…")}</option>
    </ActionMenu>
  );
}

function LocationCard({ mapStyle, c, sel, canWrite, active, setM }: Readonly<{ mapStyle: string | null; c: CustomerLive; sel: Selection; canWrite: boolean; active: boolean; setM: (m: ModalState) => void }>) {
  const t = useT();
  if (sel.kind === "unassigned") {
    return <Card title={t("Unassigned")} sub={t("{property} · units without a room or floor", { property: sel.property.name })}><p className="text-[13px] text-muted-foreground">{t("These units belong to the property but no floor or room. Open a unit and pick its space under Location.")}</p></Card>;
  }
  if (sel.kind === "property") {
    const p = sel.property;
    return (
      <Card title={p.name} sub={[t("{kind} · property", { kind: (textOf(kindLabel, p.kind, t) ?? p.kind) }), p.address, count(t, p.floors, "1 floor", "{n} floors"), count(t, p.rooms, "1 room", "{n} rooms"), units(t, p.units)].filter(Boolean).join(" · ")}
        action={canWrite && <div className="flex flex-wrap gap-2"><Btn size="sm" onClick={() => { setM({ kind: "rename", p }); }}>{t("Rename")}</Btn><Btn size="sm" onClick={() => { setM({ kind: "property", p }); }}>{t("Edit details")}</Btn>
          <Btn size="sm" onClick={() => { setM({ kind: "space", propertyId: p.id, parentSpaceId: null, spaceKind: p.kind === "office" ? "area" : "floor" }); }}><Icon name="add" /> {t(p.kind === "office" ? "Add floor / area" : "Add floor")}</Btn><Btn size="sm" variant="danger" onClick={() => { setM({ kind: "archive", p }); }}>{t("Delete")}</Btn></div>}>
        <SummaryList cols={2} items={[[t("Type"), (textOf(kindLabel, p.kind, t) ?? p.kind)], [t("Address"), p.address ?? "—"], [t("Access instructions"), p.accessInstructions ?? "—"],
          [t("Location on the map"), p.location ? showPoint(p.location) : t("No pin yet")], [t("Away/home radius"), t("{n} m", { n: p.geofenceRadiusMeters ?? DEFAULT_GEOFENCE_RADIUS })], [t("Time zone"), "Asia/Kuala_Lumpur"], [t("Last edited"), c.lastEdit ?? "—"]]} />
        {mapStyle && p.location && <PinMap key={p.id} styleUrl={mapStyle} point={p.location} label={t("Map of {name} with its pin", { name: p.name })} className="mt-3 h-56 w-full overflow-hidden rounded-md border" />}
      </Card>
    );
  }
  const s = sel.space;
  const isHolds = s.kind === "room" || s.kind === "space";
  return (
    <Card title={s.name} sub={`${(textOf(kindLabel, s.kind, t) ?? s.kind)} · ${sel.path} · ${units(t, s.units)}`}
      action={canWrite && <div className="flex flex-wrap gap-2"><Btn size="sm" onClick={() => { setM({ kind: "rename", s }); }}>{t("Rename")}</Btn>
        {!isHolds && <Btn size="sm" onClick={() => { setM({ kind: "space", propertyId: s.propertyId, parentSpaceId: s.id, spaceKind: "room" }); }}><Icon name="add" /> {t("Add room")}</Btn>}
        <Btn size="sm" variant="danger" onClick={() => { setM({ kind: "archive", s }); }}>{t("Delete")}</Btn>
        {isHolds && active && <Btn size="sm" variant="primary" onClick={() => { setM({ kind: "unit", propertyId: s.propertyId, spaceId: s.id }); }}><Icon name="add" /> {t("New unit in {name}", { name: s.name })}</Btn>}</div>}>
      <SummaryList cols={2} items={[[t("Kind"), (textOf(kindLabel, s.kind, t) ?? s.kind)], [t("Child locations"), s.children.length || t("none")], [t("Units here"), s.direct], [t("Last edited"), c.lastEdit ?? "—"]]} />
    </Card>
  );
}

/** The units card's title for the selected place. */
function unitsTitle(sel: Selection, t: T): string {
  if (sel.kind === "property") return t("All units in {name}", { name: sel.property.name });
  return sel.kind === "space" ? t("Units in {name}", { name: sel.space.name }) : t("Unassigned units in {name}", { name: sel.property.name });
}
function UnitsCard({ c, sel, nav, canWrite, onNew }: Readonly<{ c: CustomerLive; sel: Selection; nav: Nav; canWrite: boolean; onNew: () => void }>) {
  const t = useT();
  const [q, setQ] = useState(c.filter.search);
  const rows = c.units.filter((u) => !q.trim() || u.name.toLowerCase().includes(q.trim().toLowerCase()) || u.id.toLowerCase().includes(q.trim().toLowerCase()));
  const isFiltered = !!c.filter.powerState || c.filter.connections.length > 0;
  const title = unitsTitle(sel, t);
  const conn = (x: Connection) => t(connLabel[x]);
  return (
    <Card title={`${title} · ${String(isFiltered || q.trim() ? t("{n} of {total}", { n: rows.length, total: c.total }) : c.total)}`} action={canWrite && <Btn size="sm" variant="primary" onClick={onNew}><Icon name="add" /> {t("New unit")}</Btn>}>
      {isFiltered && <div className="mb-3"><Banner action={<Btn size="sm" onClick={() => { nav({ powerState: null, connections: null }); }}>{t("Clear filters")}</Btn>}>
        {t("Filtered by {filters} — clear the filter to see all {units}.", { filters: [c.filter.powerState && t("Power: {state}", { state: t(powerLabel[c.filter.powerState]) }), c.filter.connections.length > 0 && t("Connection: {state}", { state: c.filter.connections.map((item) => conn(item)).join(", ") })].filter(Boolean).join(" · "), units: units(t, c.total) })}
      </Banner></div>}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1 sm:max-w-xs"><Search placeholder={t("Search unit name or ID…")} value={q} onChange={setQ} /></div>
        <Select aria-label={t("Power")} className="w-auto" value={c.filter.powerState ?? ""} onChange={(e) => { nav({ powerState: e.target.value || null }); }}>
          <option value="">{t("Power: All")}</option>{powerStates.map((p) => <option key={p} value={p}>{t("Power: {state}", { state: t(powerLabel[p]) })}</option>)}
        </Select>
        <Select aria-label={t("Connection")} className="w-auto" value={c.filter.connections.length === 1 ? c.filter.connections[0] : ""} onChange={(e) => { nav({ connections: e.target.value || null }); }}>
          <option value="">{t("Connection: All")}</option>{connections.map((x) => <option key={x} value={x}>{t("Connection: {state}", { state: conn(x) })}</option>)}
        </Select>
      </div>
      {c.total === 0 ? <EmptyState title={t("No units here")}>{t(canWrite ? "Register a unit for this location with + New unit." : "No unit is registered at this location.")}</EmptyState> : (
        <DataTable rows={rows} rowKey={(u) => u.id} onRowClick={(u) => { nav({ unitId: u.id }); }} cols={[
          { key: "n", label: t("Unit"), render: (u) => <><b>{u.name}</b><div className="text-xs text-muted-foreground">{u.id.slice(0, 8)} · {u.model}</div></> },
          { key: "l", label: t("Location"), render: (u) => u.location, hideBelow: "sm" },
          { key: "p", label: t("Power"), render: (u) => <PowerBadge s={u.power} /> },
          { key: "c", label: t("Connection"), render: (u) => <ConnBadge s={u.conn} />, hideBelow: "sm" },
          { key: "a", label: t("Alerts"), render: (u) => (u.alerts ? <Badge tone="warn" icon="warning">{u.alerts}</Badge> : "—"), hideBelow: "md" },
          { key: "y", label: t("Policies"), render: (u) => u.policies, hideBelow: "md" },
          { key: "x", label: "", render: () => <span className="text-muted-foreground"><Icon name="chevronRight" /></span> },
        ]} />
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">{t("Pick a room in the tree to list only its units; a row opens the unit edit. Power is what the unit reports: unknown never counts as running or stopped.")}</p>
    </Card>
  );
}

// ---- unit edit ----

function UnitEdit({ live, c, x, nav, run, pending }: Readonly<{ live: UnitsLive; c: CustomerLive; x: UnitLive; nav: Nav; run: Run; pending: boolean }>) {
  const t = useT();
  const u = x.u;
  const key = `${u.id}:${String(u.version)}`;
  const [source, setSource] = useState(key);
  const [d, setD] = useState<UnitDraft>(unitDraft(u));
  const [tried, setTried] = useState(false);
  // back from creating a policy in its Attach dialog (?attach=<policy>): the dialog reopens with it ticked (UI/UX loop R44)
  const attachId = useSearchParams().get("attach");
  const [modal, setModal] = useState<null | "relocate" | "delete" | "attach">(attachId && c.canAttach && !u.archived ? "attach" : null);
  const closeAttach = () => { setModal(null); if (attachId) nav({ attach: null }); };
  if (source !== key) { // the form restarts from each saved unit version (adjust state during render)
    setSource(key);
    setD(unitDraft(u));
    setTried(false);
  }
  const isRo = !live.canWrite || u.archived;
  const errors = unitErrors(d, live.todayKL, t);
  const fieldError = (k: string) => (tried ? errors[k] : undefined);
  const changes = changedFields(u, d, t);
  const set = (patch: Partial<UnitDraft>) => { setD((v) => ({ ...v, ...patch })); };
  const place = `${d.propertyId}|${d.spaceId}`;
  const back = x.path.split(" › ").at(-1) ?? t("location");
  const save = () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    if (relocates(u, d)) { setModal("relocate"); return; }
    run(() => saveUnit(unitInput(d, c.row.orgId, u.id), u.version), t("Unit saved"));
  };
  const attachedIds = x.attached.filter((p) => p.kind === "alert").map((p) => p.id);
  return (
    <>
      <Card title={<span className="flex flex-wrap items-center gap-2">{u.displayName}<PowerBadge s={POWER_STATE.get(u.effectivePowerState) ?? "unknown"} /><ConnBadge s={u.connection} />{x.seen && <span className="text-[11px] font-normal text-muted-foreground">{t("seen {time}", { time: x.seen })}</span>}{u.activeAlertCount > 0 && <Badge tone="warn" icon="warning">{count(t, u.activeAlertCount, "1 open alert", "{n} open alerts")}</Badge>}</span>}
        sub={<>{u.id.slice(0, 8)} · {t(VERSION_V, { v: u.version })} · <Plain touch type="button" className="font-semibold text-primary" onClick={() => { nav({ unitId: null, locationId: u.archived ? null : u.spaceId ?? `unassigned:${u.propertyId}` }); }}><Icon name="chevronLeft" /> {t("back to {place}", { place: back })}</Plain></>}
        action={live.canWrite && !u.archived && <Btn size="sm" variant="danger" onClick={() => { setModal("delete"); }}>{t("Delete unit…")}</Btn>}>
        {u.archived && <div className="mb-3"><Banner tone="warn">{t("Read only — {note}. Deleted (archived) units are left out of lists, summaries and totals.", { note: x.archivedNote ?? "" })}</Banner></div>}
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Field label={t("Name")} error={fieldError("displayName")}><Input value={d.displayName} disabled={isRo} onChange={(e) => { set({ displayName: e.target.value }); }} /></Field>
          <Field label={t("Location")} hint={t("Changing it relocates the unit — a reason is asked on save; the old location stays in the history.")} error={fieldError("propertyId")}>
            <SearchSelect label={t("Location")} value={place} disabled={isRo} onChange={(v) => { const [propertyId, spaceId] = v.split("|", 2); set({ propertyId, spaceId }); }}
              options={[...(c.places.every((p) => `${p.propertyId}|${p.spaceId}` !== place) ? [{ id: place, label: t("{place} (current)", { place: x.path }) }] : []),
                ...c.places.map((p) => ({ id: `${p.propertyId}|${p.spaceId}`, label: p.label }))]} />
          </Field>
          <Field label={t("Aircon model")} hint={t(c.models.length > 0 ? "Which controls the unit has · type split (fixed)" : "Models need “View devices & models” — the current model stays")} error={fieldError("modelId")}>
            <SearchSelect label={t("Aircon model")} value={d.modelId} disabled={isRo || c.models.length === 0} onChange={(v) => { set({ modelId: v }); }}
              options={[...(c.models.every((k) => k.id !== d.modelId) ? [{ id: d.modelId, label: x.model }] : []), ...c.models.map((k) => ({ id: k.id, label: k.label }))]} />
          </Field>
          {d.installState === "planned" && <Banner tone="primary">{t("Installation planned: the installation date is set when HQ accepts the technician’s installation report. Create the installation job in Jobs.")}</Banner>}
          <Field label={t("Installed at")} hint={t("A Kuala Lumpur day · leave empty for “Not registered”")} error={fieldError("installedAt")}><Input type="date" max={live.todayKL} value={d.installedAt} disabled={isRo || d.installState === "planned"} onChange={(e) => { set({ installedAt: e.target.value }); }} /></Field>
          <Field label={t("Warranty end")} hint={t("Manufacturer warranty; coverage also counts active maintenance contracts")} error={fieldError("warrantyEnd")}><Input type="date" min={d.installedAt || undefined} value={d.warrantyEnd} disabled={isRo || d.installState === "planned"} onChange={(e) => { set({ warrantyEnd: e.target.value }); }} /></Field>
          <Field label={t("IoT device")} hint={t("The device's IoT model sets its sensors; it is shown here as registered. The aircon model above is the unit's own.")}>
            <UnitDevicePanel unitId={u.id} unitName={u.displayName} device={x.device} deviceKnown={x.deviceKnown} canWrite={live.canWrite && c.canRegisterDevice && !u.archived} iotModels={c.iotModels} />
          </Field>
          <Field label={t("Service scope")} hint={t("Target inspection groups")} error={fieldError("serviceScope")}>
            <div className="flex flex-wrap gap-3">{scopes.map((sc) => <Check key={sc} label={t(entryOf(scopeLabel, sc))} disabled={isRo} checked={d.serviceScope.includes(sc)} onChange={(on) => { set({ serviceScope: on ? [...d.serviceScope, sc] : d.serviceScope.filter((v) => v !== sc) }); }} />)}</div>
          </Field>
        </div>
        {!isRo && (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <span className="mr-auto text-[12px] text-muted-foreground">{changes.length > 0 ? `${count(t, changes.length, "1 unsaved change", "{n} unsaved changes")} · ${changes.join(", ")}` : t("No unsaved changes")}</span>
            <Btn disabled={changes.length === 0 || pending} onClick={() => { setD(unitDraft(u)); setTried(false); }}>{t("Discard")}</Btn>
            <Btn variant="primary" disabled={changes.length === 0 || pending} onClick={save}>{t("Save changes")}</Btn>
          </div>
        )}
      </Card>
      {x.explains && <ExplainCard key={u.id} request={{ kind: "unit", unitId: u.id }} hint={t("The last 24 hours beside the 7 days before, and the open alerts, in plain words.")} />}
      <Card title={t("Alert policies on this unit")} sub={t("Only {name}’s policies can be attached. The unit carries the policies, not the other way round.", { name: c.row.name })}
        action={c.canAttach && !u.archived && <Btn size="sm" onClick={() => { setModal("attach"); }}><Icon name="add" /> {t("Attach policy")}</Btn>}>
        {c.policies === null ? <p className="text-[13px] text-muted-foreground">{t("Policies need “View alert policies”.")}</p> : (
          <div className="flex flex-col">
            {x.attached.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-line py-2.5 text-[13px] first:border-0">
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{p.name}</b><Badge tone={p.kind === DEFAULT_ALERT ? "primary" : "muted"}>{p.type}</Badge>{p.madeBy && <span className="text-[11px] text-muted-foreground">{p.madeBy}</span>}</div><div className="text-xs text-muted-foreground">{p.condition}{p.on ? ` · ${p.on}` : ""}</div></div>
                <TextLink href={`/admin/alerts?tab=policies&customerId=${c.row.id}&unitId=${u.id}&policyId=${p.id}`}>{t(p.kind === DEFAULT_ALERT ? "View" : "Edit")}</TextLink>
                {p.kind === "alert" && c.canAttach && !u.archived && <Btn size="sm" variant="ghost" disabled={pending} onClick={() => { run(() => setUnitPolicies(u.id, u.version, attachedIds.filter((id) => id !== p.id)), t("“{name}” detached", { name: p.name })); }}>{t("Detach")}</Btn>}
              </div>
            ))}
          </div>
        )}
      </Card>
      <div className="flex flex-wrap gap-4 text-[13px]">
        {x.device && <TextLink href={`/admin/audit?tab=devices&deviceId=${x.device.id}`}>{t("Device events")} <Icon name="chevronRight" /></TextLink>}
        <TextLink href="/admin/audit">{t("Audit log")} <Icon name="chevronRight" /></TextLink>
      </div>
      {modal === "relocate" && <RelocateModal u={u} from={x.path} to={c.places.find((p) => `${p.propertyId}|${p.spaceId}` === place)?.label ?? ""} pending={pending} onClose={() => { setModal(null); }}
        onSave={(reason) => { run(() => saveUnit(unitInput(d, c.row.orgId, u.id, reason), u.version), t("Location changed — the old location stays in the history"), () => { setModal(null); }); }} />}
      {modal === "delete" && <DeleteUnitModal x={x} pending={pending} onClose={() => { setModal(null); }}
        onArchive={(reason) => { run(() => archiveUnit(u.id, u.version, reason), t("“{name}” taken out of use", { name: u.displayName }), () => { setModal(null); nav({ unitId: null }); }); }}
        onDelete={(reason) => { run(() => deleteUnit(u.id, u.version, reason), t("“{name}” deleted", { name: u.displayName }), () => { setModal(null); nav({ unitId: null }); }); }} />}
      {modal === "attach" && <AttachModal c={c} unit={u.displayName} attached={attachedIds} preset={attachId} pending={pending} onClose={closeAttach}
        onSave={(ids) => { run(() => setUnitPolicies(u.id, u.version, [...attachedIds, ...ids]), count(t, ids.length, "1 policy attached", "{n} policies attached"), closeAttach); }} />}
    </>
  );
}

// ---- alert policies tab ----

export function PoliciesTab({ c, run, pending }: Readonly<{ c: CustomerLive; run: Run; pending: boolean }>) {
  const t = useT();
  const router = useRouter();
  if (!c.policies) return <EmptyState title={t("Alert policies need “View alert policies”")}>{t("Ask an identity administrator for Alert policies access.")}</EmptyState>;
  return (
    <>
      <Card title={t("Alert policies of {name}", { name: c.row.name })} sub={t("Policies belong to the customer. Each unit picks which of them it carries (unit edit › Alert policies). Air-quality limits are alert policies too.")}
        action={<LinkButton size="sm" variant="primary" href={`/admin/alerts?tab=policies&customerId=${c.row.id}&new=${c.row.id}`}><Icon name="add" /> {t(NEW_POLICY_FOR, { name: c.row.name })}</LinkButton>}>
        <DataTable rows={c.policies} rowKey={(p) => p.id} onRowClick={(p) => { router.push(`/admin/alerts?tab=policies&customerId=${c.row.id}&policyId=${p.id}`); }} cols={[
          { key: "n", label: t("Policy"), render: (p) => <><b>{p.name}</b>{!p.enabled && <Badge className="ml-2">{t("Off")}</Badge>}</> },
          { key: "t", label: t("Type"), render: (p) => <Badge tone={p.kind === DEFAULT_ALERT ? "primary" : "muted"}>{p.type}</Badge> },
          { key: "c", label: t("Condition"), render: (p) => p.condition, hideBelow: "sm" },
          { key: "m", label: t("Made by"), render: (p) => p.madeBy, hideBelow: "md" },
          { key: "u", label: t("Units"), render: (p) => (p.kind === DEFAULT_ALERT ? t("All {n}", { n: p.units }) : units(t, p.units)) },
        ]} />
        <p className="mt-2 text-[11px] text-muted-foreground">{t("A row opens the policy editor (Alert policies › Policies). The default policy is on every unit; its rules can be switched per customer but it cannot be detached.")}</p>
      </Card>
      {c.rules && (
        <Card title={t("Default policy rules for {name}", { name: c.row.name })} sub={t("Limits are edited once for every customer (Alert policies › Default policy). Here you switch each rule on or off for this customer — the customer’s owner can do the same in the customer app.")}>
          <div className="flex flex-col">
            {c.rules.items.map((r) => (
              <div key={r.ruleKey} className="flex flex-wrap items-center gap-3 border-t border-line py-2.5 text-[13px] first:border-0">
                <div className="min-w-0 flex-1"><b>{r.name}</b><div className="text-xs text-muted-foreground">{r.condition}{r.note ? ` · ${r.note}` : ""}</div></div>
                <Toggle on={r.enabled} label={t("{rule} for {name}", { rule: r.name, name: c.row.name })} disabled={!c.canRules || pending}
                  onChange={(on) => { const { rules } = c; if (!rules) { return; } run(() => setDefaultRule(rules.policyId, r.ruleKey, c.row.id, on, r.version), t(on ? "{rule} switched on for {name}" : "{rule} switched off for {name}", { rule: r.name, name: c.row.name })); }} />
              </div>
            ))}
          </div>
          {!c.canRules && <p className="mt-2 text-[11px] text-muted-foreground">{t("Switching rules needs “Edit alert policies”.")}</p>}
        </Card>
      )}
    </>
  );
}

// ---- modals ----

function PropertyModal({ map, p, pending, onClose, onSave }: Readonly<{ map: MapConfig; p?: TreeProperty; pending: boolean; onClose: () => void; onSave: (d: PropertyDraft) => void }>) {
  const t = useT();
  const [d, setD] = useState<PropertyDraft>(propertyDraft(p));
  const [tried, setTried] = useState(false);
  const [pinValid, setPinValid] = useState(true);
  const [radius, setRadius] = useState(p?.geofenceRadiusMeters === null || p?.geofenceRadiusMeters === undefined ? "" : String(p.geofenceRadiusMeters));
  const parsedRadius = parseRadius(radius);
  const e: Record<string, string> = { ...propertyErrors(d, t), ...(!pinValid && { location: t("Latitude −90 to 90 and longitude −180 to 180, in degrees") }), ...(!parsedRadius.ok && { geofenceRadiusMeters: t("A whole number of metres, 50–2000") }) };
  const fieldError = (k: string) => (tried ? e[k] : undefined);
  return (
    <Modal wide open onClose={onClose} title={p ? t("Edit {name}", { name: p.name }) : t(ADD_PROPERTY)} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (Object.keys(e).length === 0) onSave({ ...d, geofenceRadiusMeters: parsedRadius.ok ? parsedRadius.radius : null }); }}>{t(p ? "Save property" : ADD_PROPERTY)}</Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Kind · required")}><Choice value={d.kind} onChange={(v: "home" | "office") => { setD({ ...d, kind: v }); }} options={[{ id: "home", label: t("Home") }, { id: "office", label: t("Office") }]} /></Field>
        <Field label={t("Name · required")} hint={t("1–120 characters, unique among the customer’s properties")} error={fieldError("name")}><Input value={d.name} onChange={(x) => { setD({ ...d, name: x.target.value }); }} /></Field>
        <Field label={t("Address")} hint={t("0–500 characters · fictional values only; shown as the site address")} error={fieldError("address")}><Input value={d.address} onChange={(x) => { setD({ ...d, address: x.target.value }); }} /></Field>
        <Field label={t("Access instructions")} hint={t("0–1000 characters · visible to a contractor only after acceptance, within the valid period")} error={fieldError("accessInstructions")}><Textarea rows={3} value={d.accessInstructions} onChange={(x) => { setD({ ...d, accessInstructions: x.target.value }); }} /></Field>
        <Field label={t("Location on the map")} hint={t("Used for the technician’s site check-in and the customer’s away/home automations. Click the map, search the address or type the coordinates.")} error={fieldError("location")}>
          <LocationPicker value={d.location} styleUrl={map.styleUrl} onSearch={map.search ? searchAddress : null} address={d.address}
            onChange={(location, valid) => { setPinValid(valid); setD((x) => ({ ...x, location })); }} />
        </Field>
        <Field label={t("Away/home radius (m)")} hint={t("50–2000 m around the pin; empty uses {n} m", { n: DEFAULT_GEOFENCE_RADIUS })} error={fieldError("geofenceRadiusMeters")}>
          <Input inputMode="numeric" value={radius} placeholder={String(DEFAULT_GEOFENCE_RADIUS)} onChange={(x) => { setRadius(x.target.value); }} />
        </Field>
      </div>
    </Modal>
  );
}

function SpaceModal({ c, init, pending, onClose, onSave }: Readonly<{ c: CustomerLive; init: { propertyId: string; parentSpaceId: string | null; spaceKind: TreeSpace["kind"] }; pending: boolean; onClose: () => void; onSave: (x: { propertyId: string; parentSpaceId: string | null; kind: TreeSpace["kind"]; name: string }) => void }>) {
  const t = useT();
  const [propertyId, setPropertyId] = useState(init.propertyId);
  const [parent, setParent] = useState(init.parentSpaceId ?? "");
  const [kind, setKind] = useState<TreeSpace["kind"]>(init.spaceKind);
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const p = c.tree.find((x) => x.id === propertyId);
  const parents = p ? flatten(p.spaces) : [];
  const e = nameError(name, t);
  return (
    <Modal open onClose={onClose} title={t("Add location")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (!e) onSave({ propertyId, kind, parentSpaceId: parent || null, name: name.trim() }); }}>{t(kindAddLabel[kind])}</Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Property")}><SearchSelect label={t("Property")} value={propertyId} onChange={(v) => { setPropertyId(v); setParent(""); }} options={c.tree.map((x) => ({ id: x.id, label: x.name }))} /></Field>
        <Field label={t("Kind · required")} hint={t("floor · area · room · space (under the parent you pick)")}><Select value={kind} onChange={(x) => { setKind(oneOf(["floor", "area", "room", "space"] as const, x.target.value, kind)); }}>{(["floor", "area", "room", "space"] as const).map((k) => <option key={k} value={k}>{(textOf(kindLabel, k, t) ?? k)}</option>)}</Select></Field>
        <Field label={t("Parent")} hint={t("Same property only; floors and areas usually sit directly under the property")}>
          <SearchSelect label={t("Parent")} value={parent} onChange={setParent}
            options={[{ id: "", label: t("{name} (top level)", { name: p?.name ?? t("Property") }) }, ...parents.map((x) => ({ id: x.id, label: x.name, detail: textOf(kindLabel, x.kind, t) ?? x.kind }))]} />
        </Field>
        <Field label={t("Name · required")} hint={t("1–120 characters, unique among its siblings")} error={tried ? e : undefined}><Input value={name} onChange={(x) => { setName(x.target.value); }} /></Field>
        <p className="text-[11px] text-muted-foreground">{t("A parent in another property, or a parent change that creates a cycle, is rejected with VALIDATION.")}</p>
      </div>
    </Modal>
  );
}

function RenameModal({ name, where, pending, onClose, onSave }: Readonly<{ name: string; where: string; pending: boolean; onClose: () => void; onSave: (name: string) => void }>) {
  const t = useT();
  const [v, setV] = useState(name);
  const [tried, setTried] = useState(false);
  const e = nameError(v, t);
  return (
    <Modal open onClose={onClose} title={t("Rename {name}", { name })} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending || v.trim() === name} onClick={() => { setTried(true); if (!e) onSave(v.trim()); }}>{t("Save name")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-muted-foreground">{t("Only the name changes; units, child locations and history stay attached. The customer sees the new name immediately.")}</p>
        <SummaryList items={[[t("Location"), `${name} · ${where}`]]} />
        <Field label={t("New name")} hint={t("1–120 characters, unique among its siblings. Saved with a version check — an older version is CONFLICT.")} error={tried ? e : undefined}><Input value={v} onChange={(x) => { setV(x.target.value); }} /></Field>
      </div>
    </Modal>
  );
}

/** customers.delete (DEC-103): a reason, and what is removed with the customer and what stops it. */
function DeleteCustomerModal({ name, canForce, pending, onClose, onSave }: Readonly<{ name: string; canForce: boolean; pending: boolean; onClose: () => void; onSave: (reason: string, force: boolean) => void }>) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [force, setForce] = useState(noForce);
  const problem = reasonError(reason, t);
  return (
    <Modal open onClose={onClose} title={t("Delete customer")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="danger" disabled={pending || !forceReady(force, name)} onClick={() => { setTried(true); if (!problem) onSave(reason.trim(), force.on); }}>{t("Delete")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px]">{t("Delete {name}? Its locations (properties and spaces) are removed with it. A customer with units, jobs, contracts, invoices or users cannot be deleted.", { name })}</p>
        <Field label={t("Reason")} error={tried ? problem : undefined}><Textarea value={reason} maxLength={1000} onChange={(e) => { setReason(e.target.value); }} /></Field>
        {canForce && <ForceDeleteField name={name} what={t("also deletes its accounts, even those with history. Units, jobs, contracts, invoices and reports still stop it.")} force={force} onChange={setForce} />}
      </div>
    </Modal>
  );
}

function ArchiveLocationModal({ p, s, pending, onClose, onSave }: Readonly<{ p?: TreeProperty; s?: TreeSpace; pending: boolean; onClose: () => void; onSave: (reason: string) => void }>) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const name = p?.name ?? s?.name ?? "";
  const children = p ? p.spaces.length : s?.children.length ?? 0;
  const held = p ? p.units : s?.units ?? 0;
  const isBlocked = children > 0 || held > 0;
  const e = reasonError(reason, t);
  return (
    <Modal open onClose={onClose} title={t("Delete {name}?", { name })} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="danger" disabled={pending || isBlocked} onClick={() => { setTried(true); if (!e) onSave(reason.trim()); }}>{t(p ? "Delete property" : kindDeleteLabel[s?.kind ?? "room"])}</Btn></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-muted-foreground">{t("Deleting takes the location out of the customer’s tree (archived). Its history stays in the audit log.")}</p>
        {isBlocked && <Banner tone="crit">{t("{name} still contains {what}. Move or delete them first (unit › Location).", { name, what: [children && count(t, children, "1 location", "{n} locations"), held && units(t, held)].filter(Boolean).join(t(" and ")) })}</Banner>}
        <Field label={t(REASON_REQUIRED)} hint={t("1–1000 characters")} error={tried ? e : undefined}><Textarea rows={2} value={reason} disabled={isBlocked} onChange={(x) => { setReason(x.target.value); }} /></Field>
      </div>
    </Modal>
  );
}

function NewUnitModal({ live, c, init, pending, onClose, onSave }: Readonly<{ live: UnitsLive; c: CustomerLive; init: { propertyId: string; spaceId: string }; pending: boolean; onClose: () => void; onSave: (d: UnitDraft, device: NewUnitDevice | null) => void }>) {
  const t = useT();
  const [d, setD] = useState<UnitDraft>({ ...unitDraft(undefined, init.propertyId, init.spaceId), modelId: c.models[0]?.id ?? "" });
  const [device, setDevice] = useState<{ value: NewUnitDevice | null; incomplete: boolean }>({ value: null, incomplete: false }); // the optional device connected with the unit (DEC-105)
  const [tried, setTried] = useState(false);
  const e: Record<string, string> = {
    ...unitErrors(d, live.todayKL, t),
    ...(device.incomplete && !device.value && { device: t("Choose the device, or leave it out") }),
  };
  const fieldError = (k: string) => (tried ? e[k] : undefined);
  const set = (patch: Partial<UnitDraft>) => { setD((v) => ({ ...v, ...patch })); };
  const p = c.tree.find((x) => x.id === d.propertyId);
  return (
    <Modal open wide onClose={onClose} title={t("New unit")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (Object.keys(e).length === 0) onSave(d, device.value); }}>{t("Register unit")}</Btn></>}>
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <p className="text-[12px] text-muted-foreground sm:col-span-2">{t("The location and the model must belong to this customer.")}</p>
        <Field label={t("Customer · fixed")}><Input value={c.row.name} disabled /></Field>
        <Field label={t("Location · required")} error={fieldError("propertyId")}><SearchSelect label={t("Location · required")} value={d.propertyId} onChange={(v) => { set({ propertyId: v, spaceId: "" }); }} options={c.tree.map((x) => ({ id: x.id, label: x.name }))} /></Field>
        <Field label={t("Room / space · optional")} hint={t("Same property only. Leave empty for no room or floor.")}>
          <SearchSelect label={t("Room / space · optional")} value={d.spaceId} onChange={(v) => { set({ spaceId: v }); }}
            options={[{ id: "", label: t("— not assigned —") }, ...(p ? flatten(p.spaces) : []).map((x) => ({ id: x.id, label: x.name, detail: textOf(kindLabel, x.kind, t) ?? x.kind }))]} />
        </Field>
        <Field label={t("Aircon model · required")} hint={t(c.models.length > 0 ? "Which controls the unit has" : "Models need “View devices & models”")} error={fieldError("modelId")}>
          <SearchSelect label={t("Aircon model · required")} value={d.modelId} onChange={(v) => { set({ modelId: v }); }} placeholder={c.models.length === 0 ? t("no model available") : undefined}
            options={c.models.map((k) => ({ id: k.id, label: k.label }))} />
        </Field>
        <Field label={t("Display name · required")} hint={t("1–120 characters, unique in its room")} error={fieldError("displayName")}><Input value={d.displayName} onChange={(x) => { set({ displayName: x.target.value }); }} /></Field>
        <Field label={t("Installation")} hint={t("A planned unit is installed by a technician; HQ creates the installation job for it.")} className="sm:col-span-2">
          <Choice value={d.installState} onChange={(installState) => { set({ installState, ...(installState === "planned" && { installedAt: "", warrantyEnd: "" }) }); }} options={[{ id: "installed" as const, label: t("Already installed") }, { id: "planned" as const, label: t("Installation planned") }]} />
        </Field>
        <Field label={t("Installed at · optional")} hint={t("A Kuala Lumpur day · leave empty for “Not registered”")} error={fieldError("installedAt")}><Input type="date" max={live.todayKL} value={d.installedAt} disabled={d.installState === "planned"} onChange={(x) => { set({ installedAt: x.target.value }); }} /></Field>
        <Field label={t("Warranty end · optional")} error={fieldError("warrantyEnd")}><Input type="date" min={d.installedAt || undefined} value={d.warrantyEnd} disabled={d.installState === "planned"} onChange={(x) => { set({ warrantyEnd: x.target.value }); }} /></Field>
        <Field label={t("Service scope · required · type: split (fixed)")} error={fieldError("serviceScope")} className="sm:col-span-2">
          <div className="flex flex-wrap gap-3">{scopes.map((sc) => <Check key={sc} label={t(entryOf(scopeLabel, sc))} checked={d.serviceScope.includes(sc)} onChange={(on) => { set({ serviceScope: on ? [...d.serviceScope, sc] : d.serviceScope.filter((v) => v !== sc) }); }} />)}</div>
        </Field>
        {c.canRegisterDevice && <NewUnitDeviceSection iotModels={c.iotModels} onChange={(value, incomplete) => { setDevice({ value, incomplete }); }} />}
      </div>
    </Modal>
  );
}

function RelocateModal({ u, from, to, pending, onClose, onSave }: Readonly<{ u: ApiUnitDetail; from: string; to: string; pending: boolean; onClose: () => void; onSave: (reason: string) => void }>) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const e = reasonError(reason, t);
  return (
    <Modal open onClose={onClose} title={t("Change location")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (!e) onSave(reason.trim()); }}>{t("Save location")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <SummaryList items={[[t("Unit"), `${u.displayName} · ${t(VERSION_V, { v: u.version })}`], [t("Current"), from], [t("New"), to]]} />
        <Field label={t("Change reason · required")} hint={t("1–1000 characters. Saved with the before/after values in the audit log.")} error={tried ? e : undefined}><Textarea rows={2} value={reason} onChange={(x) => { setReason(x.target.value); }} /></Field>
        <p className="text-[11px] text-muted-foreground">{t("Keeps the unit ID; version {from} → {to}. Alert policies stay attached to the unit.", { from: u.version, to: u.version + 1 })}</p>
      </div>
    </Modal>
  );
}

function DeleteUnitModal({ x, pending, onClose, onArchive, onDelete }: Readonly<{ x: UnitLive; pending: boolean; onClose: () => void; onArchive: (reason: string) => void; onDelete: (reason: string) => void }>) {
  const t = useT();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const e = reasonError(reason, t);
  const isBlocked = !!x.blockers?.length;
  const go = (fn: (r: string) => void) => { setTried(true); if (!e) fn(reason.trim()); };
  return (
    <Modal open onClose={onClose} title={t("Delete unit")} footer={<><Btn onClick={onClose}>{t("Close")}</Btn><Btn variant="danger" disabled={pending || isBlocked} onClick={() => { go(onArchive); }}>{t("Delete unit")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-muted-foreground">{t("Removes the unit from lists, totals and candidates. Its history is kept (archived), and its active automations are switched off.")}</p>
        <SummaryList items={[[t("Unit"), `${x.u.displayName} · ${t(VERSION_V, { v: x.u.version })}`], [t("Location"), x.path]]} />
        {isBlocked && x.blockers && (
          <Banner tone="crit"><b>{t("This unit is still in use")}</b>
            <ul className="mt-1 list-disc pl-4 [&>li]:leading-6">{x.blockers.map((b) => <li key={b.label}>{b.href ? <TextLink href={b.href}>{b.label}</TextLink> : b.label}</li>)}</ul>
            <div className="mt-1 text-[12px]">{t("End or move these first. Ended history alone does not block deletion.")}</div>
          </Banner>
        )}
        {x.blockers === null && <Banner>{t("Your permissions don’t show this unit’s contracts, jobs or device binding; they are checked when you delete.")}</Banner>}
        <Field label={t(REASON_REQUIRED)} hint={t("1–1000 characters")} error={tried ? e : undefined}><Textarea rows={2} value={reason} onChange={(v) => { setReason(v.target.value); }} /></Field>
        <details className="text-[12px] text-muted-foreground">
          <summary className="cursor-pointer font-semibold">{t("Registered by mistake?")}</summary>
          <p className="mt-1">{t("A unit that never had a contract, a job or an IoT device can be removed completely; any other unit is refused and has to be deleted as above.")}</p>
          <Btn size="sm" variant="ghost" className="mt-1" disabled={pending || isBlocked} onClick={() => { go(onDelete); }}>{t("Remove permanently")}</Btn>
        </details>
      </div>
    </Modal>
  );
}

function AttachModal({ c, unit, attached, preset, pending, onClose, onSave }: Readonly<{ c: CustomerLive; unit: string; attached: string[]; preset: string | null; pending: boolean; onClose: () => void; onSave: (ids: string[]) => void }>) {
  const t = useT();
  const options = (c.policies ?? []).filter((p) => p.kind === "alert");
  const [pick, setPick] = useState<string[]>(() => (preset && !attached.includes(preset) && options.some((p) => p.id === preset) ? [preset] : []));
  // a policy made for this customer comes back here, to this unit with its dialog open (no hunting for the unit again)
  const params = useSearchParams();
  const here = `${usePathname()}?${new URLSearchParams([...params.entries()].filter(([k]) => k !== "attach")).toString()}`;
  const policyFormHref = `/admin/alerts?tab=policies&customerId=${encodeURIComponent(c.row.id)}&new=${encodeURIComponent(c.row.id)}&returnTo=${encodeURIComponent(here)}`;
  return (
    <Modal open onClose={onClose} title={t("Attach policies to {unit}", { unit })} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending || pick.length === 0} onClick={() => { onSave(pick); }}>{pick.length > 0 ? count(t, pick.length, "Attach 1 policy", "Attach {n} policies") : t("Attach policy")}</Btn></>}>
      <div className="flex flex-col gap-2">
        <p className="text-[13px] text-muted-foreground">{t("Showing {name}’s policies only. The default policy is always on and not listed.", { name: c.row.name })}</p>
        {options.length === 0 && <EmptyState title={t("No customer policies yet")} action={<LinkButton size="sm" variant="primary" href={policyFormHref}><Icon name="add" /> {t(NEW_POLICY_FOR, { name: c.row.name })}</LinkButton>}>{t("Create one for this customer; you come back here to attach it.")}</EmptyState>}
        {options.map((p) => {
          const isAlready = attached.includes(p.id);
          return (
            <div key={p.id} className={cx("rounded-xl border border-line px-3 py-2", isAlready && "bg-surface2/60")}>
              <Check disabled={isAlready} checked={isAlready || pick.includes(p.id)} onChange={(on) => { setPick((v) => (on ? [...v, p.id] : v.filter((x) => x !== p.id))); }}
                label={<span><b>{p.name}</b> <Badge>{p.type}</Badge>{!p.enabled && <Badge className="ml-1">{t("Off")}</Badge>}<span className="block text-xs text-muted-foreground">{p.condition}{isAlready ? ` · ${t("Already attached")}` : ""}</span></span>} />
            </div>
          );
        })}
        <p className="text-[11px] text-muted-foreground">{t("Disabled policies can be attached; they start alerting once enabled.")} {options.length > 0 && <TextLink href={policyFormHref}><Icon name="add" /> {t(NEW_POLICY_FOR, { name: c.row.name })}</TextLink>}</p>
      </div>
    </Modal>
  );
}

// ---- client users (FR-A17) ----

function UsersTab({ live, c, run, pending }: Readonly<{ live: UnitsLive; c: CustomerLive; run: Run; pending: boolean }>) {
  const t = useT();
  const [invite, setInvite] = useState(false);
  const [change, setChange] = useState<null | { u: ClientUserRow; kind: "role" | "status" | "remove" | "signout" }>(null);
  const canWrite = live.canWrite;
  const act = (u: ClientUserRow, a: string) => {
    switch (a) {
      case "role":
      case "status":
      case "remove":
      case "signout": { setChange({ u, kind: a }); break; }
      case "resend": { run(() => resendInvite(u.id), t("Set-up e-mail sent again to {email}", { email: u.email })); break; }
      case "reset": { run(() => previewPasswordReset(u.email), t("Password reset preview created — the same generic message for every address")); break; }
      default: // a menu item that opens nothing here
    }
  };
  return (
    <Card title={t("Client users of {name}", { name: c.row.name })} sub={t("People who sign in to the customer app. They only ever see {name}’s properties and units.", { name: c.row.name })}
      action={canWrite && <Btn size="sm" variant="primary" onClick={() => { setInvite(true); }}><Icon name="add" /> {t("Add user")}</Btn>}>
      {c.users.length === 0 ? <EmptyState title={t("No client users yet")}>{t("Add the customer’s owner first; the owner can then add and manage users from the customer app.")}</EmptyState> : (
        <DataTable rows={c.users} rowKey={(u) => u.id} cols={[
          { key: "u", label: t("User"), render: (u) => <><b>{u.name ?? u.email}</b><div className="text-xs text-muted-foreground">{u.sub}</div></> },
          { key: "r", label: t("Role"), render: (u) => <Badge tone={u.role === "owner" ? "primary" : "muted"}>{t(u.role === "owner" ? "Owner" : "Member")}</Badge> },
          { key: "s", label: t("Status"), render: (u) => <Badge tone={USER_TONE.get(u.status) ?? "muted"}>{t(USER_STATUS.get(u.status) ?? "Disabled")}</Badge> },
          { key: "l", label: t("Last sign-in"), render: (u) => u.lastSignIn, hideBelow: "md" },
          { key: "c", label: t("Notification channels"), render: (u) => u.channels, hideBelow: "md" },
          { key: "a", label: "", render: (u) => canWrite && (
            <ActionMenu label={t("Actions for {email}", { email: u.email })} disabled={pending} onChoose={(v) => { act(u, v); }}>
              {!u.lastOwner && <option value="role">{t("Change role (Owner / Member)")}</option>}
              {u.status === "invited" && <option value="resend">{t("Resend set-up e-mail")}</option>}
              <option value="reset">{t("Reset password")}</option>
              {u.status === "active" && u.membershipId && <option value="signout">{t("Sign out everywhere…")}</option>}
              {u.status !== "invited" && !u.lastOwner && <option value="status">{t(u.status === "disabled" ? "Enable sign-in" : "Disable sign-in")}</option>}
              {!u.lastOwner && <option value="remove">{t("Remove from customer")}</option>}
            </ActionMenu>
          ) },
        ]} />
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">{t("Client users have no permission editor — the customer's owners also manage them from the customer app (Users: add, roles, access, remove). Contractors manage their own staff in the partner app; HQ sets permissions and access periods in Access & roles. The last active owner cannot be demoted, disabled or removed.")}</p>
      {invite && <InviteModal c={c} pending={pending} onClose={() => { setInvite(false); }} onSave={(email, role, name) => { run(() => inviteClientUser(c.row.id, email, role, name), t("{name} added — a set-up e-mail is on its way to {email}", { name: name.trim(), email: email.trim() }), () => { setInvite(false); }); }} />}
      {change && <ClientUserModal change={change} pending={pending} onClose={() => { setChange(null); }} onSave={(role, reason) => {
        const { u, kind } = change;
        const close = () => { setChange(null); };
        if (kind === "remove") { run(() => removeClientUser(u.id, u.version, reason), t("{email} removed from {name}", { email: u.email, name: c.row.name }), close); return; }
        if (kind === "signout") { run(() => signOutEverywhere(u.membershipId ?? "", reason), t("Signed out everywhere — every session of {email} has ended", { email: u.email }), close); return; }
        const next = u.status === "disabled" ? "active" : "disabled";
        const status = kind === "status" ? next : undefined;
        const roleDone = role === "owner" ? "Role changed to Owner" : "Role changed to Member";
        const signInDone = status === "active" ? "Sign-in enabled" : "Sign-in disabled";
        run(() => updateClientUser(u.id, u.version, { customerId: c.row.id, email: u.email, clientRole: role, ...(status && { status }), reason }),
          t(kind === "role" ? roleDone : signInDone), close);
      }} />}
    </Card>
  );
}

/** Adds a client user: the account is created at once and gets a set-up e-mail (IR461). */
function InviteModal({ c, pending, onClose, onSave }: Readonly<{ c: CustomerLive; pending: boolean; onClose: () => void; onSave: (email: string, role: "owner" | "member", name: string) => void }>) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"owner" | "member">("member");
  const [tried, setTried] = useState(false);
  const e = inviteError(email, c.users, t);
  const ne = personNameError(name, t); // the person's name, worded as on the partner and customer Users pages
  return (
    <Modal open onClose={onClose} title={t("Add client user")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (!e && !ne) onSave(email, role, name); }}>{t("Add user")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Name")} error={tried ? ne : undefined}><Input value={name} maxLength={120} onChange={(x) => { setName(x.target.value); }} /></Field>
        <Field label={t("Email")} hint={t("One account per person; the set-up e-mail goes to this address")} error={tried ? e : undefined}><Input type="email" value={email} onChange={(x) => { setEmail(x.target.value); }} /></Field>
        <Field label={t("Role")}><Choice value={role} onChange={(v: "owner" | "member") => { setRole(v); }} options={[{ id: "member", label: t("Member") }, { id: "owner", label: t("Owner") }]} /></Field>
      </div>
    </Modal>
  );
}

/** The dialog title of a change to a client user (English; translated by the caller). */
function userChangeTitle(kind: string, status: string): string {
  switch (kind) {
    case "role": { return "Change role of {email}"; }
    case "remove": { return "Remove {email}?"; }
    case "signout": { return "Sign out {email} everywhere?"; }
    default: { return status === "disabled" ? "Enable sign-in for {email}" : "Disable sign-in for {email}"; }
  }
}
const USER_CHANGE_SAVE = new Map([["remove", "Remove user"], ["signout", "Sign out everywhere"]]);
function ClientUserModal({ change, pending, onClose, onSave }: Readonly<{ change: { u: ClientUserRow; kind: "role" | "status" | "remove" | "signout" }; pending: boolean; onClose: () => void; onSave: (role: "owner" | "member", reason: string) => void }>) {
  const t = useT();
  const { u, kind } = change;
  const [role, setRole] = useState<"owner" | "member">(u.role === "owner" ? "member" : "owner");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const e = reasonError(reason, t);
  const title = t(userChangeTitle(kind, u.status), { email: u.email });
  const saveText = USER_CHANGE_SAVE.get(kind) ?? "Save";
  return (
    <Modal open onClose={onClose} title={title} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant={kind === "remove" || kind === "signout" ? "danger" : "primary"} disabled={pending} onClick={() => { setTried(true); if (!e) onSave(kind === "role" ? role : u.role, reason.trim()); }}>{t(saveText)}</Btn></>}>
      <div className="flex flex-col gap-3">
        {kind === "role" && <Field label={t("New role")}><Choice value={role} onChange={(v: "owner" | "member") => { setRole(v); }} options={[{ id: "member", label: t("Member") }, { id: "owner", label: t("Owner") }]} /></Field>}
        {kind === "remove" && <p className="text-[13px] text-muted-foreground">{t("The user loses access to the customer app; their membership ends now. The history stays in the audit log.")}</p>}
        {kind === "signout" && <p className="text-[13px] text-muted-foreground">{t("Ends every session of this user now, in all four apps. Their access stays: the next sign-in asks for their password again. For a lost device or a suspected takeover.")}</p>}
        {kind === "status" && <p className="text-[13px] text-muted-foreground">{t(u.status === "disabled" ? "The user can sign in again." : "The user cannot sign in until sign-in is enabled again; the membership ends now.")}</p>}
        <Field label={t(REASON_REQUIRED)} hint={t("1–1000 characters, stored in the audit log")} error={tried ? e : undefined}><Textarea rows={2} value={reason} onChange={(x) => { setReason(x.target.value); }} /></Field>
      </div>
    </Modal>
  );
}

// ---- warranty & coverage (FR-A19) ----

const coverageTone: Record<CoverageRow["status"], "ok" | "primary" | "warn" | "crit"> = { contract: "ok", under_warranty: "primary", expiring: "warn", no_coverage: "crit" };
const resultLabel: Record<"ready" | "warning" | "error", string> = { ready: "ready", warning: "warning", error: "error" };
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function WarrantyTab({ live }: Readonly<{ live: UnitsLive }>) {
  const t = useT();
  const [pending, run] = useAction();
  const [f, setF] = useState<CoverageFilter>({ customerId: "", coverage: "", within: "" });
  const [claim, setClaim] = useState<ClaimCandidate | null>(null);
  const w = live.warranty;
  if (!w) return <EmptyState title={t("Coverage needs “View customers & units” or “View contracts”")}>{t("Ask an identity administrator for Customers & units or Contracts access.")}</EmptyState>;
  const rows = w.rows.filter((r) => coverageMatch(r, f));
  const k = w.kpis;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <SearchSelect label={t("Customer")} className="w-52" value={f.customerId} onChange={(v) => { setF({ ...f, customerId: v }); }}
          options={[{ id: "", label: t("Customer: All") }, ...w.customers.map((x) => ({ id: x.id, label: x.name }))]} />
        <Select aria-label={t("Coverage")} className="w-auto" value={f.coverage} onChange={(e) => { setF({ ...f, coverage: oneOf(["", ...coverageStatuses], e.target.value, f.coverage) }); }}>
          <option value="">{t("Coverage: All")}</option><option value="contract">{t(MAINTENANCE_CONTRACT)}</option><option value="under_warranty">{t("Under warranty")}</option><option value="expiring">{t("Ending within 90 days")}</option><option value="no_coverage">{t("No coverage")}</option>
        </Select>
        <Select aria-label={t("Ends within")} className="w-auto" value={f.within} onChange={(e) => { setF({ ...f, within: oneOf(["", ...withinDays], e.target.value, f.within) }); }}>
          <option value="">{t("Ends within: any")}</option>{withinDays.map((d) => <option key={d} value={d}>{t("Ends within: {n} days", { n: d })}</option>)}
        </Select>
      </div>
      <div className="grid-fluid" style={{ ["--min" as string]: "180px" }}>
        <Kpi label={t("Under warranty")} value={k.underWarranty} sub={t("of {units}", { units: units(t, k.total) })} />
        <Kpi label={t("Warranty ends ≤ 90 days")} value={k.within90} tone={k.within90 ? "warn" : undefined} sub={t("{n} within 30 days", { n: k.within30 })} />
        {/* the tile's call to act lists its units, where each row has Renewal offer (UI/UX loop R101) */}
        <Kpi label={t("Out of warranty, no contract")} value={k.noCoverage} tone={k.noCoverage ? "crit" : undefined}
          sub={k.noCoverage > 0 ? <Plain type="button" touch className="text-xs font-semibold text-primary hover:underline" aria-pressed={f.coverage === "no_coverage"} onClick={() => { setF({ ...f, coverage: f.coverage === "no_coverage" ? "" : "no_coverage" }); }}>{t(f.coverage === "no_coverage" ? "Clear filter" : "Offer maintenance")}</Plain> : t("Offer maintenance")} />
        <Kpi label={t(MAINTENANCE_CONTRACT)} value={k.contract} sub={k.contractNames} />
      </div>
      <Card title={t("Units by coverage end")} sub={t("{n} of {total}", { n: rows.length, total: w.rows.length })} action={<Btn size="sm" disabled={rows.length === 0} onClick={() => { download("warranty-coverage.csv", coverageCsv(rows)); }}>{t("Export CSV")}</Btn>}>
        <DataTable rows={rows} rowKey={(r) => r.unitId} cols={[
          { key: "u", label: t("Unit"), render: (r) => <><b>{r.unit}</b><div className="text-xs text-muted-foreground">{r.sub}</div></> },
          { key: "c", label: t("Customer"), render: (r) => r.customer, hideBelow: "sm" },
          { key: "m", label: t("Model"), render: (r) => r.model, hideBelow: "md" },
          { key: "w", label: t("Warranty end"), render: (r) => r.ends },
          { key: "k", label: t(MAINTENANCE_CONTRACT), render: (r) => r.contracts, hideBelow: "md" },
          { key: "s", label: t("Status"), render: (r) => <Badge tone={coverageTone[r.status]}>{r.statusText}</Badge> },
          { key: "a", label: t("Action"), render: (r) => {
            const contractId = r.contractIds[0];
            return (contractId
              ? <TextLink href={`/admin/billing/contracts?contractId=${contractId}`}>{t("Open contract")}</TextLink>
              : <TextLink href={`/admin/billing/contracts?customerId=${r.customerId}&unitId=${r.unitId}`}>{t("Renewal offer")}</TextLink>);
          } },
        ]} />
        <p className="mt-2 text-[11px] text-muted-foreground">{t("The warranty end is set on the unit (unit edit › Warranty end) or by the CSV import. Coverage = an active maintenance contract, otherwise the warranty; fewer than 90 days left counts as ending.")}</p>
      </Card>
      <Card title={t("Warranty on jobs")} sub={t("Jobs completed while the unit’s warranty ran whose accepted report lists replaced parts — the parts cost is claimable from the manufacturer until a claim is filed.")}>
        {w.claims === null && <p className="text-[13px] text-muted-foreground">{t("Claimable jobs need “View maintenance jobs”.")}</p>}{w.claims?.length === 0 && <p className="text-[13px] text-muted-foreground">{t("No claimable job right now.")}</p>}{w.claims && w.claims.length > 0 && (
          <div className="flex flex-col">
            {w.claims.map((x) => (
              <div key={x.jobId} className="flex flex-wrap items-center gap-3 border-t border-line py-2.5 text-[13px] first:border-0">
                <div className="min-w-0 flex-1"><b>{x.unit}</b> <span className="text-muted-foreground">· {t("{type} job {id} · completed {date}", { type: typeLabel(x.type, t), id: x.jobId.slice(0, 8), date: x.completed })}</span><div className="text-xs text-muted-foreground">{t("Parts: {parts} · Claim {amount} · not filed", { parts: x.parts, amount: x.amountMinor ? amount(x.amountMinor, x.currency) : t("amount to enter") })}</div></div>
                <TextLink href={`/admin/jobs?jobId=${x.jobId}`}>{t("Job")} <Icon name="chevronRight" /></TextLink>
                {w.canClaim && <Btn size="sm" disabled={pending} onClick={() => { setClaim(x); }}>{t("Mark claim filed")}</Btn>}
              </div>
            ))}
          </div>
        )}
      </Card>
      {claim && <ClaimModal x={claim} pending={pending} onClose={() => { setClaim(null); }}
        onSave={(label, minor, reason) => { run(() => recordWarrantyClaim(claim.jobId, claim.version, label, minor, claim.currency, reason), t("Warranty claim filed for {unit}", { unit: claim.unit }), () => { setClaim(null); }); }} />}
    </>
  );
}

function ClaimModal({ x, pending, onClose, onSave }: Readonly<{ x: ClaimCandidate; pending: boolean; onClose: () => void; onSave: (label: string, amountMinor: number, reason: string) => void }>) {
  const t = useT();
  const [label, setLabel] = useState(x.partLabel);
  const [value, setValue] = useState(x.amountMinor ? (x.amountMinor / 100).toFixed(2) : "");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const minor = Math.round(Number(value) * 100);
  const e = { label: nameError(label, t), value: /^\d+(\.\d{1,2})?$/.test(value.trim()) && minor > 0 ? undefined : t("An amount above 0 with at most 2 decimals"), reason: reasonError(reason, t) };
  return (
    <Modal open onClose={onClose} title={t("File warranty claim · {unit}", { unit: x.unit })} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={() => { setTried(true); if (!e.label && !e.value && !e.reason) onSave(label, minor, reason.trim()); }}>{t("Mark claim filed")}</Btn></>}>
      <div className="flex flex-col gap-3">
        <SummaryList items={[[t("Job"), t("{type} · {id} · completed {date}", { type: typeLabel(x.type, t), id: x.jobId.slice(0, 8), date: x.completed })], [t("Parts in the report"), x.parts]]} />
        <Field label={t("Part · required")} hint={t("1–120 characters")} error={tried ? e.label : undefined}><Input value={label} onChange={(v) => { setLabel(v.target.value); }} /></Field>
        <Field label={t("Claim amount ({currency}) · required", { currency: x.currency })} error={tried ? e.value : undefined}><Input inputMode="decimal" value={value} onChange={(v) => { setValue(v.target.value); }} /></Field>
        <Field label={t(REASON_REQUIRED)} hint={t("1–1000 characters, e.g. the manufacturer’s claim reference")} error={tried ? e.reason : undefined}><Textarea rows={2} value={reason} onChange={(v) => { setReason(v.target.value); }} /></Field>
      </div>
    </Modal>
  );
}

// ---- CSV import (FR-A18) ----

function ImportWizard({ live, onClose }: Readonly<{ live: UnitsLive; onClose: () => void }>) {
  const i = useI18n(), { t } = i;
  const [pending, run] = useAction();
  const [customerId, setCustomerId] = useState(live.activeCustomers[0]?.id ?? "");
  const [file, setFile] = useState<{ name: string; text: string; size: number } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ApiImportPreview | null>(null);
  const [result, setResult] = useState<ApiUnitImport | null>(null);
  const [undoReason, setUndoReason] = useState("");
  const [tried, setTried] = useState(false);
  const shape = file ? csvShape(file.text) : null;
  const isTooBig = !!file && file.size > 900_000;
  const missing = importFields.filter((x) => x.required && !lookup(mapping, x.key));
  const customer = live.activeCustomers.find((x) => x.id === customerId)?.name ?? "";
  if (result) {
    const isUndoable = result.state === "imported" && Date.parse(result.undoUntil) > Date.parse(live.now); // the business clock of the last render
    return (
      <Modal open wide onClose={onClose} title={t(result.state === "undone" ? "Import undone" : "Units imported")} footer={<Btn onClick={onClose}>{t("Close")}</Btn>}>
        <div className="flex flex-col gap-3">
          <Banner tone={result.state === "undone" ? "warn" : "ok"}>{result.state === "undone"
            ? t("The imported units, rooms and properties are archived again and their devices unbound.")
            : t("{units} created for {customer} · {locations} and {properties} added · {rows} skipped.", { units: units(t, result.createdUnitIds.length), locations: count(t, result.createdSpaceIds.length, "1 location", "{n} locations"), properties: count(t, result.createdPropertyIds.length, "1 property", "{n} properties"), rows: count(t, result.skippedRowNumbers.length, "1 row", "{n} rows"), customer })}</Banner>
          {result.state === "imported" && <SummaryList items={[[t("Skipped rows"), result.skippedRowNumbers.join(", ") || t("none")], [t("Undo possible until"), t("{time} — only while no unit has telemetry or jobs", { time: showTime(result.undoUntil, i.display) })]]} />}
          {isUndoable && <>
            <Field label={t("Undo reason")} error={tried && reasonError(undoReason, t) ? reasonError(undoReason, t) : undefined}><Textarea rows={2} value={undoReason} onChange={(v) => { setUndoReason(v.target.value); }} /></Field>
            <div><Btn variant="danger" disabled={pending} onClick={() => { setTried(true); if (!reasonError(undoReason, t)) run(() => importUndo(result.id, result.version, undoReason), t("Import undone"), setResult); }}>{t("Undo import")}</Btn></div>
          </>}
        </div>
      </Modal>
    );
  }
  if (preview) {
    const importable = preview.readyCount + preview.warningCount;
    return (
      <Modal open wide onClose={onClose} title={t("Import units from CSV · 2 / 2 — preview")} footer={<>
        <Btn onClick={() => { setPreview(null); }}><Icon name="arrowLeft" /> {t("Back")}</Btn>
        <Btn disabled={!preview.errorCount && !preview.warningCount} onClick={() => { download(`${preview.fileName.replace(/\.csv$/i, "")}-report.csv`, errorReportCsv(preview.rows, t)); }}>{t("Download error report")}</Btn>
        <Btn variant="primary" disabled={pending || !importable} onClick={() => { run(() => importCommit(preview.previewId, customerId), (x) => t("{units} imported", { units: units(t, x.createdUnitIds.length) }), setResult); }}>{count(t, importable, "Import 1 valid row", "Import {n} valid rows")}</Btn>
      </>}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]"><Badge tone="ok">{t("{n} ready", { n: preview.readyCount })}</Badge><Badge tone="warn">{count(t, preview.warningCount, "1 warning", "{n} warnings")}</Badge><Badge tone="crit">{count(t, preview.errorCount, "1 error", "{n} errors")}</Badge><span className="text-muted-foreground">{customer} · {preview.fileName}</span></div>
          <DataTable rows={preview.rows} rowKey={(r) => String(r.rowNumber)} cols={[
            { key: "n", label: t("Row"), render: (r) => r.rowNumber },
            { key: "l", label: t("Location / unit"), render: (r) => <><b>{importPlace(r)}</b><div className="text-xs text-muted-foreground">{r.unitName || "—"}</div></> },
            { key: "m", label: t("Model · serial"), render: (r) => `${r.modelCode || "—"} · ${r.serial ?? "—"}`, hideBelow: "sm" },
            { key: "r", label: t("Result"), render: (r) => <span className="flex items-start gap-2"><Badge tone={RESULT_TONE.get(r.result) ?? "crit"}>{t(resultLabel[r.result])}</Badge><span className="text-xs">{importMessage(r, t)}</span></span> },
          ]} />
          <p className="text-[11px] text-muted-foreground">{t("Nothing is written until you import. Error rows are skipped; the import runs as one change set, is recorded in the audit log and can be undone for 24 h while no unit has telemetry or jobs. The preview expires after 30 minutes.")}</p>
        </div>
      </Modal>
    );
  }
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    setFile({ name: f.name, size: f.size, text });
    setMapping(autoMapping(csvShape(text).header));
    setPreview(null);
  };
  const validate = () => {
    setTried(true);
    if (!file || !customerId || missing.length > 0 || isTooBig) return;
    run(() => importPreview(customerId, file.name, file.text, Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))),
      (p) => t("{n} of {total} rows can be imported", { n: p.readyCount + p.warningCount, total: p.rows.length }), setPreview);
  };
  return (
    <Modal open wide onClose={onClose} title={t("Import units from CSV · 1 / 2")} footer={<><Btn onClick={onClose}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={validate}>{t("Validate")} <Icon name="arrowRight" /></Btn></>}>
      <div className="flex flex-col gap-3">
        <Field label={t("Customer")} hint={t("Rows are created under this customer only. Properties, floors and rooms that do not exist yet are created.")} error={tried && !customerId ? t("Choose a customer") : undefined}>
          <SearchSelect label={t("Customer")} value={customerId} onChange={(v) => { setCustomerId(v); setPreview(null); }} options={live.activeCustomers.map((x) => ({ id: x.id, label: x.name }))} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Input aria-label={t("CSV file")} type="file" accept=".csv,text/csv" className="text-[13px]" onChange={(v) => { void pick(v.target.files?.[0]); }} />
          <Btn size="sm" variant="ghost" onClick={() => { download("units-template.csv", importTemplate); }}>{t("Download template")}</Btn>
        </div>
        {file && <p className="text-[12px] text-muted-foreground"><Icon name="document" /> {file.name} · {count(t, shape?.rows ?? 0, "1 row", "{n} rows")} · {count(t, shape?.header.length ?? 0, "1 column", "{n} columns")} · UTF-8 · {Math.max(1, Math.round(file.size / 1024))} KB{isTooBig ? ` — ${t("too large: split the file (at most about 900 KB, 1000 rows)")}` : ""}</p>}
        {tried && !file && <p className="text-[12px] text-crit">{t("Choose a CSV file")}</p>}
        {file && (
          <div className="rounded-xl border border-line">
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2 bg-surface2 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"><span>{t("CSV column")}</span><span>{t("Field")}</span><span /></div>
            {importFields.map((x) => (
              <div key={x.key} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 border-t border-line px-3 py-1.5 text-[13px]">
                <Select aria-label={t("Column for {field}", { field: t(x.label) })} value={mapping[x.key] ?? ""} onChange={(v) => { setMapping({ ...mapping, [x.key]: v.target.value }); }}>
                  <option value="">{t("— not in the file —")}</option>{shape?.header.map((h) => <option key={h} value={h}>{h}</option>)}
                </Select>
                <span>{t(x.label)}</span>
                <span className={cx("text-[11px]", x.required ? "font-semibold text-ink" : "text-muted-foreground")}>{t(x.required ? "Required" : "Optional")}</span>
              </div>
            ))}
          </div>
        )}
        {tried && missing.length > 0 && <p className="text-[12px] text-crit">{t("Map the required fields: {fields}", { fields: missing.map((x) => t(x.label)).join(", ") })}</p>}
      </div>
    </Modal>
  );
}
