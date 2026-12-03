"use client";
const CONTRACTOR = "contractor";
const ORGANIZATION = "organization";
const TECHNICIAN = "technician";
const PERMISSIONS = "permissions";

import { useRef, useState } from "react";
import { Badge, Banner, Btn, Card, Check, Choice, EmptyState, Field, Input, ListRow, Modal, Page, Search, SearchSelect, Select, Textarea, Plain, ScrollX, type Tone } from "@ac/web/components/ui";
import { useI18n, useT } from "@ac/web/components/I18n";
import { showTime } from "@ac/web/lib/i18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import { focusField } from "@ac/web/lib/focusField";
import {
  allowedFor, allPermissions, MEMBER_FIELDS, memberDraft, memberErrors, memberFieldId, memberInput, orgKind, permissionRows, resourceWord, revokeInput, roleDefaults, roleWord, selfBlocked,
  type ApiOrganization, type MemberDraft, type MemberRow, type PermissionRow, type Role, type ScopeRef,
} from "@ac/web/lib/members";
import { deleteMember, revokeMember, saveMember, signOutEverywhere } from "../actions";
import { DeleteDialog } from "@ac/web/components/DeleteDialog";
import { oneOf } from "@ac/web/lib/oneOf";
import { permissionLabel } from "@ac/web/lib/permissionLabels";
import { Icon } from "@ac/web/components/Icon";
import { DateTimeSelect } from "@ac/web/components/TimeSelect";

interface Live {
  now: string; canWrite: boolean; canForce: boolean; selfUserId: string; tenantId: string; scope: { role?: string; status?: string; organizationId?: string }; rows: MemberRow[];
  /** a membership ID, "new" for the blank form, or "missing" when the URL names one the list does not hold */
  selected: string;
  users: { id: string; name: string }[]; orgs: ApiOrganization[]; properties: { id: string; name: string }[]; units: { id: string; name: string }[];
}

/** A membership's tone: active, revoked by HQ, or inactive. */
function memberTone(u: { active: boolean; revoked: boolean }): Tone {
  if (u.active) return "ok";
  return u.revoked ? "crit" : "muted";
}
/** Access & roles (FR-A03) in API mode: the organization / role / status filters and the selected membership live in
the URL; saving and revoking are members.save through a Server Action (a revoke sets validUntil to now). The
organization filter and the scope targets are search-selects (DD-A03, IR321). Texts in the display language; the
valid period is typed in the display time zone (IR302). */
/** The right column when no membership is open: an asked one this list does not hold (with Clear the filters when a
filter may hide it), or none chosen yet — no form opens on its own for a member nobody picked. */
function NoMembership({ missing, scope, onClear }: Readonly<{ missing: boolean; scope: { role?: string; status?: string; organizationId?: string }; onClear: () => void }>) {
  const { t } = useI18n();
  if (!missing) return <Card title={t("Membership")}><EmptyState title={t("Choose a membership")}>{t("Pick one in the list to see or change its access, or start a New membership.")}</EmptyState></Card>;
  const filtered = [scope.role, scope.status, scope.organizationId].some(Boolean);
  return (
    <EmptyState title={t("That membership is not in this list")} action={filtered ? <Btn size="sm" onClick={onClear}>{t("Clear the filters")}</Btn> : undefined}>
      {t("It does not exist, or the organization, role or status filter hides it.")}
    </EmptyState>
  );
}

/** A permission in words, its code small beside it so an administrator can match the two (IR821). */
function PermissionName({ code }: Readonly<{ code: string }>) {
  const t = useT();
  return <span className="text-xs">{permissionLabel(code, t)} <span className="font-mono text-[10px] text-muted-foreground">{code}</span></span>;
}

export function AccessView({ live }: Readonly<{ live: Live }>) {
  const i = useI18n(), { t } = i, zone = i.display.timeZone;
  const nav = useUrlPatch();
  const [pending, run] = useAction();
  const [q, setQ] = useState("");
  const isMissing = live.selected === "missing";
  // "none": nothing chosen yet, so no form opens on its own (NoMembership)
  const sel = live.selected === "new" || isMissing ? null : live.rows.find((r) => r.id === live.selected) ?? null;
  const key = sel ? `${sel.id}:${String(sel.version)}` : "new";
  const [source, setSource] = useState(key);
  const [d, setD] = useState<MemberDraft>(memberDraft(sel?.m, live.tenantId, zone, live.now));
  const [tried, setTried] = useState(false);
  const [revoke, setRevoke] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const revoked = useRef(false); // the revoke took "Revoke access…" away with it: focus goes to the membership's row (IR622)
  const [signOut, setSignOut] = useState<string | null>(null); // the reason while the Sign out everywhere modal is open (IR385)
  const [scopeKind, setScopeKind] = useState<"unit" | "property" | "organization">("unit");
  const [scopeId, setScopeId] = useState("");
  if (source !== key) { // the form restarts from each saved membership version (adjust state during render)
    setSource(key);
    setD(memberDraft(sel?.m, live.tenantId, zone, live.now));
    setTried(false);
  }
  const errors = memberErrors(d, { selfUserId: live.selfUserId, current: sel?.m }, t);
  const set = (patch: Partial<MemberDraft>) => { setD((x) => ({ ...x, ...patch })); };
  const isNew = !sel;
  const isSelf = d.userId === live.selfUserId;
  const allowed = allowedFor[d.role];
  const has = (p?: string) => !!p && d.permissions.includes(p);
  const toggle = (p: string, on: boolean) => { set({ permissions: on ? [...new Set([...d.permissions, p])] : d.permissions.filter((x) => x !== p) }); };
  const setWrite = (r: PermissionRow, on: boolean) => {
    const { write, read } = r;
    if (!write) return;
    set({ permissions: on ? [...new Set([...d.permissions, write, ...(read ? [read] : [])])] : d.permissions.filter((x) => x !== write) });
  };
  const blocked = (p: string) => !allowed.includes(p) || !live.canWrite || (isSelf && selfBlocked.includes(p) && !(sel?.m.permissions ?? []).includes(p));
  // a role's starting scope: the tenant for HQ, the chosen organization for a contractor, none for a technician
  const roleScopes = (r: Role): ScopeRef[] => {
    if (r === "admin") return [{ kind: "tenant", id: live.tenantId }];
    if (r === CONTRACTOR && d.organizationId) return [{ kind: ORGANIZATION, id: d.organizationId }];
    return [];
  };
  const chooseRole = (r: Role) => {
    set({ role: r, permissions: roleDefaults[r], organizationId: "", scopes: roleScopes(r) });
  };
  const chooseOrg = (id: string) => { set({ organizationId: id, scopes: d.role === CONTRACTOR ? [{ kind: ORGANIZATION, id }] : d.scopes }); };
  const orgs = live.orgs.filter((o) => o.kind === orgKind(d.role, d.employment));
  const customers = live.orgs.filter((o) => o.kind === "customer");
  const scopeTargets = () => {
    if (scopeKind === "unit") return live.units;
    if (scopeKind === "property") return live.properties;
    return customers.map((o) => ({ id: o.id, name: o.name }));
  };
  const targets = scopeTargets();
  const kindWord: Partial<Record<ScopeRef["kind"], string>> = { tenant: t("Tenant"), unit: t("Unit"), property: t("Property"), organization: t("Customer organization") };
  const scopeList = (kind: ScopeRef["kind"]): { id: string; name: string }[] => {
    if (kind === "unit") return live.units;
    if (kind === "property") return live.properties;
    return live.orgs;
  };
  const scopeName = (s: ScopeRef) => (s.kind === "tenant" ? t("All customers (tenant)") : scopeList(s.kind).find((x) => x.id === s.id)?.name ?? s.id.slice(0, 8));
  const memberWord = (u: { active: boolean; revoked: boolean }) => {
    if (u.active) return t("Active");
    return t(u.revoked ? "Revoked" : "Inactive");
  };
  const roles = [{ id: "admin" as const, label: t("Admin") }, { id: "contractor" as const, label: t("Contractor") }, { id: "technician" as const, label: t("Technician") }];
  const save = () => {
    setTried(true);
    // a refused save takes the focus to the first field to fix, top to bottom: the form is long, and Save sits at its end (IR622)
    const bad = MEMBER_FIELDS.find((k) => errors[k]);
    if (bad) { focusField(memberFieldId(bad)); return; }
    run(() => saveMember(memberInput(d, sel?.id, zone), sel?.version), t(sel ? "Access saved — open screens pick up the new scope on their next action" : "Membership created"), (m) => { nav({ membershipId: m.id }); });
  };
  const doRevoke = () => {
    if (!sel || !revoke?.trim()) return;
    run(
      () => revokeMember(revokeInput(sel.m, live.tenantId, zone, revoke), sel.version), // the saved membership, ending now (IR492, IR703)
      t("Access revoked — the membership is now inactive"), () => { revoked.current = true; setRevoke(null); });
  };
  const doSignOut = () => {
    if (!sel || !signOut?.trim()) return;
    run(() => signOutEverywhere(sel.id, signOut), t("Signed out everywhere — every session of {name} has ended", { name: sel.name }), () => { setSignOut(null); });
  };
  const fieldError = (k: string) => (tried ? errors[k] : undefined);
  const shown = live.rows.filter((r) => !q || `${r.name} ${r.label}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page>
      <div className="flex flex-wrap items-center gap-3">
        <SearchSelect className="w-64" label={t("Filter by organization")} value={live.scope.organizationId ?? ""} onChange={(v) => { nav({ organizationId: v || null, membershipId: null }); }}
          options={[{ id: "", label: t("Organization: All") }, ...live.orgs.filter((o) => o.kind !== "customer").toSorted((a, b) => a.name.localeCompare(b.name)).map((o) => ({ id: o.id, label: o.name }))]} />
        <Choice value={live.scope.role ?? "all"} onChange={(v) => { nav({ role: v === "all" ? null : v, membershipId: null }); }} options={[{ id: "all", label: t("All roles") }, ...roles]} />
        <Choice value={live.scope.status ?? "all"} onChange={(v) => { nav({ status: v === "all" ? null : v, membershipId: null }); }} options={[{ id: "all", label: t("All") }, { id: "active", label: t("Active") }, { id: "inactive", label: t("Inactive") }, { id: "revoked", label: t("Revoked") }]} />
      </div>
      <div className="split-rev">
        <Card title={t("Memberships")} sub={t("{n} · HQ, contractor and technician", { n: live.rows.length })} action={live.canWrite && <Btn size="sm" variant="primary" onClick={() => { nav({ membershipId: "new" }); }}><Icon name="add" /> {t("New membership")}</Btn>} className="self-start">
          <div className="mb-2"><Search placeholder={t("Search name or organization…")} value={q} onChange={setQ} /></div>
          {shown.length === 0 ? <EmptyState title={t("No memberships")}>{t("No membership matches these filters.")}</EmptyState> : <div className="flex flex-col gap-1.5">{shown.map((u) => <ListRow key={u.id} id={`member-row-${u.id}`} selected={sel?.id === u.id} onClick={() => { nav({ membershipId: u.id }); }}><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><b className="truncate text-[13px]">{u.name}</b><Badge tone={memberTone(u)}>{memberWord(u)}</Badge></div><div className="truncate text-[11px] text-muted-foreground">{u.label}</div></div></ListRow>)}</div>}
          <p className="mt-3 text-[11px] text-muted-foreground">{t("Client accounts are not listed here — they are managed per customer in Customers & units › Users.")}</p>
        </Card>
        {sel === null && live.selected !== "new" ? (
          <NoMembership missing={isMissing} scope={live.scope} onClear={() => { nav({ role: null, status: null, organizationId: null }); }} />
        ) : (
        <Card title={sel ? sel.name : t("New membership")} sub={sel ? t("{validity} · scope version {scope} · version {v}", { validity: sel.validity, scope: sel.m.scopeVersion, v: sel.version }) : t("For an existing user, or a new person whose account is created with it")}>
          <div className="flex flex-col gap-5">
            {!live.canWrite && <Banner>{t("Read only — editing needs “Edit users & roles”.")}</Banner>}
            {sel?.m.revokedAt && <Banner tone="warn">{t("Access revoked {date}: the sign-in is off, and their company or customer cannot extend or enable it again. Saving a later “Valid until” gives the access back and turns the sign-in on.", { date: showTime(sel.m.revokedAt, i.display) })}</Banner>}
            <section>
              <h3 className="mb-2 text-[13px] font-bold">{t("Identity & role")}</h3>
              <div className="grid-fluid" style={{ ["--min" as string]: "220px" }}>
                {isNew && live.canWrite && <div className="col-span-full"><Choice value={d.creatingUser ? "new" : "existing"} onChange={(v: string) => { set({ creatingUser: v === "new" }); }} options={[{ id: "existing", label: t("Existing user") }, { id: "new", label: t("New person") }]} /></div>}
                {isNew && d.creatingUser ? <>
                  <Field label={t("Name")} error={fieldError("newUser.displayName")}><Input id={memberFieldId("newUser.displayName")} value={d.inviteName} maxLength={120} onChange={(e) => { set({ inviteName: e.target.value }); }} /></Field>
                  <Field label={t("Email")} error={fieldError("newUser.email")} hint={t("Their account is created now; the set-up e-mail goes to this address")}><Input id={memberFieldId("newUser.email")} type="email" value={d.inviteEmail} onChange={(e) => { set({ inviteEmail: e.target.value }); }} /></Field>
                </> : <Field label={t("User")} error={fieldError("userId")} hint={isNew ? undefined : t("Fixed after creation")}><Select id={memberFieldId("userId")} value={d.userId} disabled={!isNew || !live.canWrite} onChange={(e) => { set({ userId: e.target.value }); }}><option value="">{t("Select…")}</option>{live.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>}
                <Field label={t("Organization")} error={fieldError("organizationId")} hint={isNew ? undefined : t("Fixed after creation")}><Select id={memberFieldId("organizationId")} value={d.organizationId} disabled={!isNew || !live.canWrite} onChange={(e) => { chooseOrg(e.target.value); }}><option value="">{t("Select…")}</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
              </div>
              <div className="mt-3"><div className="mb-1 text-xs font-semibold">{t("Role")}</div>{isNew ? <Choice value={d.role} onChange={chooseRole} options={roles} /> : <Badge tone="primary">{roleWord(d.role, d.role === TECHNICIAN ? d.employment : null, t)}</Badge>}<p className="mt-1 text-[11px] text-muted-foreground">{t("Choosing a role only pre-checks its typical permissions; every permission below stays editable. The client role is not offered here.")}</p></div>
              {d.role === TECHNICIAN && <div className="mt-3 max-w-xs"><Field label={t("Employment")}><Select value={d.employment} disabled={!isNew || !live.canWrite} onChange={(e) => { set({ employment: oneOf(["external", "internal"] as const, e.target.value, d.employment), organizationId: "" }); }}><option value="internal">{t("Internal (HQ field team)")}</option><option value="external">{t("External (contractor)")}</option></Select></Field></div>}
            </section>
            <section>
              <h3 className="mb-1 text-[13px] font-bold">{t("Scope")}</h3>
              {d.role === "admin" ? <p className="text-xs text-muted-foreground">{t("Admins act on every customer of the tenant.")} <Badge tone="primary">{t("All customers (tenant)")}</Badge></p> : null}{d.role !== "admin" && d.role === CONTRACTOR && <p className="text-xs text-muted-foreground">{d.organizationId ? t("Contractors act for their own organization ({name}).", { name: scopeName({ kind: ORGANIZATION, id: d.organizationId }) }) : t("Contractors act for their own organization.")}</p>}{d.role !== "admin" && d.role !== CONTRACTOR && <>
                  <div className="flex flex-wrap gap-1.5">{d.scopes.map((s) => <span key={`${s.kind}:${s.id}`} className="inline-flex items-center gap-1 rounded-full bg-surface2 px-2.5 py-1 text-xs">{kindWord[s.kind] ?? s.kind} · {scopeName(s)}{live.canWrite && <Plain touch aria-label={t("Remove scope")} onClick={() => { set({ scopes: d.scopes.filter((x) => x !== s) }); }}><Icon name="close" /></Plain>}</span>)}{d.scopes.length === 0 && <span className="text-xs text-muted-foreground">{t("No targets — zero business targets.")}</span>}</div>
                  {live.canWrite && <div className="mt-2 flex flex-wrap items-end gap-2"><Field label={t("Add scope")}><Select id={memberFieldId("scopes")} value={scopeKind} onChange={(e) => { setScopeKind(oneOf(["unit", "property", ORGANIZATION] as const, e.target.value, scopeKind)); setScopeId(""); }}><option value="unit">{t("Unit")}</option><option value="property">{t("Property")}</option><option value="organization">{t("Customer organization")}</option></Select></Field><Field label={t("Target")}><SearchSelect className="w-64" label={t("Target")} value={scopeId} onChange={setScopeId} placeholder={t("Type to search…")} options={targets.filter((x) => d.scopes.every((s) => s.id !== x.id)).map((x) => ({ id: x.id, label: x.name }))} /></Field><Btn size="sm" disabled={!scopeId} onClick={() => { set({ scopes: [...d.scopes, { kind: scopeKind, id: scopeId }] }); setScopeId(""); }}><Icon name="add" /> {t("Add")}</Btn></div>}
                  {fieldError("scopes") && <p className="mt-1 text-xs text-crit">{fieldError("scopes")}</p>}
                </>}
            </section>
            <section>
              <h3 className="mb-2 text-[13px] font-bold">{t("Valid period")}</h3>
              <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>
                <Field label={t("Valid from")} error={fieldError("validFrom")} hint={t("Times in {zone}", { zone })}><DateTimeSelect id={memberFieldId("validFrom")} value={d.validFrom} disabled={!live.canWrite} onChange={(v) => { set({ validFrom: v }); }} /></Field>
                <Field label={t("Valid until")} error={fieldError("validUntil")} hint={t(d.role === TECHNICIAN && d.employment === "external" ? "Required for external technicians" : "Optional — revoking sets it to now")}><DateTimeSelect id={memberFieldId("validUntil")} value={d.validUntil} disabled={!live.canWrite} onChange={(v) => { set({ validUntil: v }); }} /></Field>
              </div>
            </section>
            <section>
              <h3 className="mb-2 text-[13px] font-bold">{t("Permissions · {n} of {total}", { n: d.permissions.length, total: allPermissions.length })}</h3>
              <ScrollX><table id={memberFieldId(PERMISSIONS)} className="w-full min-w-[560px] text-left text-[13px]"><thead className="text-[11px] uppercase text-muted-foreground"><tr><th className="py-1.5 pr-3">{t("Resource")}</th><th className="pr-3">{t("permission::Read")}</th><th className="pr-3">{t("Write")}</th><th>{t("Actions")}</th></tr></thead><tbody>{permissionRows.map((r) => (
                <tr key={r.res} className="border-t border-line"><td className="py-2 pr-3 font-semibold">{resourceWord(r.res, t)}</td>
                  <td className="pr-3">{r.read ? <Check label={<PermissionName code={r.read} />} checked={has(r.read)} disabled={blocked(r.read) || has(r.write)} onChange={(v) => { if (r.read) toggle(r.read, v); }} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="pr-3">{r.write ? <Check label={<PermissionName code={r.write} />} checked={has(r.write)} disabled={blocked(r.write)} onChange={(v) => { setWrite(r, v); }} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td><div className="flex flex-wrap gap-x-3 gap-y-2">{(r.actions ?? []).map((a) => <Check key={a} label={<PermissionName code={a} />} checked={has(a)} disabled={blocked(a)} onChange={(v) => { toggle(a, v); }} />)}{!r.actions && <span className="text-muted-foreground">—</span>}</div></td></tr>
              ))}</tbody></table></ScrollX>
              <p className="mt-2 text-[11px] text-muted-foreground">{t("Write includes Read (Read is locked on while Write is on). Actions are independent of Read/Write — e.g. “Edit billing” issues invoices but confirming payments needs “Confirm payments”; “Edit MRV reports” drafts reports but recording a review needs “Review MRV reports” and changing emission factors needs “Change emission factors”.")}{isSelf ? ` ${t("“Edit users & roles” and “Override restrictions” cannot be granted to yourself.")}` : ""}</p>
              {fieldError(PERMISSIONS) && <p className="mt-1 text-xs text-crit">{fieldError(PERMISSIONS)}</p>}
            </section>
            {live.canWrite && <>
              <Field label={t("Change reason · required")} error={fieldError("reason")} hint={t("1–1000 characters, stored in the audit log")}><Textarea id={memberFieldId("reason")} value={d.reason} maxLength={1000} onChange={(e) => { set({ reason: e.target.value }); }} /></Field>
              <div className="flex flex-wrap justify-end gap-2">{sel?.active && <Btn variant="danger" disabled={pending} onClick={() => { revoked.current = false; setRevoke(""); }}>{t("Revoke access…")}</Btn>}{sel?.active && <Btn disabled={pending} onClick={() => { setSignOut(""); }}>{t("Sign out everywhere…")}</Btn>}{sel && <Btn variant="danger" disabled={pending} onClick={() => { setRemoving(true); }}>{t("Delete account…")}</Btn>}<Btn variant="primary" disabled={pending} onClick={save}>{t(sel ? "Save changes" : "Create membership")}</Btn></div>
            </>}
          </div>
        </Card>
        )}
      </div>
      <Modal open={revoke !== null} onClose={() => { setRevoke(null); }} title={t("Revoke access — {name}", { name: sel?.name ?? "" })} finalFocus={() => (revoked.current && sel ? document.getElementById(`member-row-${sel.id}`) : true)} footer={<><Btn onClick={() => { setRevoke(null); }}>{t("Cancel")}</Btn><Btn variant="danger" disabled={pending || !revoke?.trim()} onClick={doRevoke}>{t("Revoke")}</Btn></>}>
        <p className="text-[13px]">{t("Revoking sets “Valid until” to now and turns their sign-in off. Only HQ can give the access back — their company or customer cannot extend, enable or add them again. The membership stays listed; nothing is deleted.")}</p>
        {sel?.role === TECHNICIAN && <p className="mt-2 text-[11px] text-muted-foreground">{t("A job assigned to this technician that has not started is released and returns to be assigned; its assigners are notified.")}</p>}
        <Field label={t("Reason")}><Textarea value={revoke ?? ""} maxLength={1000} onChange={(e) => { setRevoke(e.target.value); }} /></Field>
      </Modal>
      <Modal open={signOut !== null} onClose={() => { setSignOut(null); }} title={t("Sign out {name} everywhere?", { name: sel?.name ?? "" })} footer={<><Btn onClick={() => { setSignOut(null); }}>{t("Cancel")}</Btn><Btn variant="danger" disabled={pending || !signOut?.trim()} onClick={doSignOut}>{t("Sign out everywhere")}</Btn></>}>
        <p className="text-[13px]">{t("Ends every session of this user now, in all four apps. Their access stays: the next sign-in asks for their password and two-step code again.")}</p>
        <Field label={t("Reason · required")} hint={t("1–1000 characters, stored in the audit log")}><Textarea value={signOut ?? ""} maxLength={1000} onChange={(e) => { setSignOut(e.target.value); }} /></Field>
        <p className="mt-2 text-[11px] text-muted-foreground">{t("For a lost device or a suspected takeover. Revoke access ends the membership instead.")}</p>
      </Modal>
      {removing && sel && <DeleteDialog title={t("Delete account — {name}", { name: sel.name })} text={t("Delete the account of {name}? The person and their sign-in are deleted with it. Only an account that never acted, with no assignment or certificate, can be deleted; otherwise revoke the access.", { name: sel.name })} pending={pending}
        onClose={() => { setRemoving(false); }} force={live.canForce ? { name: sel.name, what: t("also deletes an account that has history (it keeps its audit rows); not one with assignments or certificates") } : undefined}
        onConfirm={(reason, force) => { run(() => deleteMember(sel.id, sel.version, reason, force), t("Account deleted"), () => { setRemoving(false); nav({ membershipId: null }); }); }} />}
    </Page>
  );
}
