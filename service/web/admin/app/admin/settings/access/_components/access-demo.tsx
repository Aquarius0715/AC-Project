"use client";
const CONTRACTOR = "contractor";
const TECHNICIAN = "technician";
const HQ = "HQ (tenant)";
const CONTRACTOR_A = "contractor-a";

import { useState } from "react";
import { Badge, Banner, Btn, Card, Check, Choice, Field, Input, ListRow, Modal, Page, Search, Textarea, useToast, MockSearchSelect } from "@ac/web/components/ui";
import { Icon } from "@ac/web/components/Icon";
import type { NonEmpty } from "@ac/web/lib/lists";
import { allPermissions, type PermissionRow, permissionRows as rows } from "@ac/web/lib/members";

interface U { id: string; role: string; org: string; email: string; role2: "admin" | "contractor" | "technician" }
const users: NonEmpty<U> = [
  { id: "hq-operator", role: "Admin · HQ", org: HQ, email: "r.operator@hq.example", role2: "admin" },
  { id: "hq-restriction-manager", role: "Admin · HQ", org: HQ, email: "r.lim@hq.example", role2: "admin" },
  { id: "aziz.contractor-a", role: "Contractor · contractor-a", org: CONTRACTOR_A, email: "aziz@contractor-a.example", role2: CONTRACTOR },
  { id: "tech-internal-a", role: "Technician · internal · HQ field team", org: HQ, email: "ali@hq.example", role2: TECHNICIAN },
  { id: "tech-external-b", role: "Technician · external · contractor-a", org: CONTRACTOR_A, email: "b@contractor-a.example", role2: TECHNICIAN },
  { id: "tech-external-old", role: "Technician · external · contractor-a", org: CONTRACTOR_A, email: "old@contractor-a.example", role2: TECHNICIAN },
];
// 38 canonical permissions (BR-A03, IR107/IR115): resource rows with READ / WRITE plus independent actions (shared matrix).
const all = allPermissions;
const notAdmin = new Set(["partner.accept", "partner.assign", "partner.review", "device.maintain", "control.diagnose", "restriction.write", "restriction.override"]);
const preset: Record<U["role2"], string[]> = {
  admin: all.filter((p) => !notAdmin.has(p)),
  contractor: ["partner.accept", "partner.assign", "partner.review"],
  technician: ["control.diagnose", "device.maintain", "alert.read", "alert.resolve"],
};

/** The Phase 1A demo of the access manager (fixture users). */
export function AccessDemo() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<U | "new">(users[1] ?? users[0]);
  const [role, setRole] = useState<U["role2"]>("admin");
  const [checked, setChecked] = useState<string[]>(preset.admin);
  const [reason, setReason] = useState("");
  const [end, setEnd] = useState("");
  const [message, setMessage] = useState<{ t: "crit" | "ok" | "warn"; m: string } | null>(null);
  const [revoke, setRevoke] = useState(false);
  const list = users.filter((u) => !q || (u.id + u.role + u.email).toLowerCase().includes(q.toLowerCase()));
  const pick = (u: U | "new") => { setSel(u); setMessage(null); const r = u === "new" ? CONTRACTOR : u.role2; setRole(r); setChecked(preset[r]); setReason(""); setEnd(""); };
  const choose = (r: U["role2"]) => { setRole(r); setChecked(preset[r]); };
  const total = all.length;
  const has = (p?: string) => !!p && checked.includes(p);
  const set = (p: string, v: boolean) => { setChecked((c) => (v ? [...new Set([...c, p])] : c.filter((x) => x !== p))); };
  // Write includes Read: turning Write on also turns Read on, and Read stays locked while Write is on.
  const setWrite = (r: PermissionRow, v: boolean) => {
    const { write, read } = r;
    if (!write) return;
    setChecked((c) => (v ? [...new Set([...c, write, ...(read ? [read] : [])])] : c.filter((x) => x !== write)));
  };
  const save = () => {
    if (!reason.trim()) { setMessage({ t: "crit", m: "Change reason is required (1–1000 characters)." }); return; }
    if (role === TECHNICIAN && sel !== "new" && sel.role.includes("external") && !end) { setMessage({ t: "crit", m: "External technicians need a “Valid until” end date (VALIDATION)." }); return; }
    if (checked.includes("restriction.override") && sel !== "new" && sel.id === "hq-operator") { setMessage({ t: "crit", m: "FORBIDDEN — you cannot grant yourself restriction.override." }); return; }
    setMessage({ t: "ok", m: "Saved — scopeVersion incremented and recorded in the audit log." }); toast("Access saved");
  };
  const current = sel === "new" ? null : sel;
  return (
    <Page>
      <div className="split-rev">
        <Card title="Users" action={<Btn size="sm" variant="primary" onClick={() => { pick("new"); }}><Icon name="add" /> New user</Btn>} sub={`${String(users.length)} · members.list · identity.write`} className="self-start">
          <div className="mb-2"><Search placeholder="Search name, email, organization…" value={q} onChange={setQ} /></div>
          <div className="flex flex-col gap-1.5">{list.map((u) => <ListRow key={u.id} selected={sel !== "new" && sel.id === u.id} onClick={() => { pick(u); }}><div className="min-w-0"><b className="text-[13px]">{u.id}</b><div className="truncate text-[11px] text-muted-foreground">{u.role}</div></div></ListRow>)}</div>
          <p className="mt-3 text-[11px] text-muted-foreground">Client accounts are not listed here — they are managed per customer in Customers & units › Users.</p>
        </Card>
        <Card title={current ? current.id : "New user"} sub={current ? `${current.email} · scopeVersion 1 · last changed 2026-09-02 by hq-operator` : "Identity & role"}>
          <div className="flex flex-col gap-5">
            <section>
              <h3 className="mb-2 text-[13px] font-bold">Identity & role</h3>
              <p className="mb-2 text-xs text-muted-foreground">Choosing a role only pre-checks its typical permissions; every permission below stays editable.</p>
              <div className="grid-fluid" style={{ ["--min"as string]: "220px" }}>
                {/* keyed by the person: uncontrolled fields start again from each pick (R843) */}
                <Field label="Organization"><MockSearchSelect key={current?.id ?? "new"} label="Organization" initial={current?.org} options={["HQ (tenant)", "contractor-a"]} /></Field>
                <Field label="Person (email)"><Input key={current?.id ?? "new"} defaultValue={current?.email ?? ""} placeholder="name@example.com" /></Field>
              </div>
              <div className="mt-3"><div className="mb-1 text-xs font-semibold">Role</div><Choice value={role} onChange={choose} options={[{ id: "admin", label: "Admin" }, { id: CONTRACTOR, label: "Contractor" }, { id: TECHNICIAN, label: "Technician" }]} /><p className="mt-1 text-[11px] text-muted-foreground">Client role is not offered here (Customers & units › Users).</p></div>
            </section>
            <section><h3 className="mb-1 text-[13px] font-bold">Scope</h3><p className="text-xs text-muted-foreground">Admins act on every customer of the tenant. <Badge tone="primary">All customers (HQ tenant)</Badge></p></section>
            <section>
              <h3 className="mb-2 text-[13px] font-bold">Valid period</h3>
              <div className="grid-fluid" style={{ ["--min"as string]: "200px" }}><Field label="Valid from"><Input defaultValue="2026-01-05 09:00" /></Field><Field label="Valid until" hint="Optional for HQ and contractors. Revoking = setting “Valid until” to now."><Input type="date" value={end} onChange={(e) => { setEnd(e.target.value); }} /></Field></div>
            </section>
            <section>
              <h3 className="mb-2 text-[13px] font-bold">Permissions · {checked.length} of {total}</h3>
              <div className="scroll-x"><table className="w-full min-w-[560px] text-left text-[13px]"><thead className="text-[11px] uppercase text-muted-foreground"><tr><th className="py-1.5 pr-3">Resource</th><th className="pr-3">Read</th><th className="pr-3">Write</th><th>Actions</th></tr></thead><tbody>{rows.map((r) => <tr key={r.res} className="border-t border-line"><td className="py-2 pr-3 font-semibold">{r.res}</td><td className="pr-3">{r.read ? <Check label={<span className="font-mono text-xs">{r.read}</span>} checked={has(r.read)} disabled={has(r.write)} onChange={(v) => { if (r.read) set(r.read, v); }} /> : <span className="text-muted-foreground">—</span>}</td><td className="pr-3">{r.write ? <Check label={<span className="font-mono text-xs">{r.write}</span>} checked={has(r.write)} onChange={(v) => { setWrite(r, v); }} /> : <span className="text-muted-foreground">—</span>}</td><td><div className="flex flex-wrap gap-x-3 gap-y-1">{(r.actions ?? []).map((a) => <Check key={a} label={<span className="font-mono text-xs">{a}</span>} checked={has(a)} onChange={(v) => { set(a, v); }} />)}{!r.actions && <span className="text-muted-foreground">—</span>}</div></td></tr>)}</tbody></table></div>
              <p className="mt-2 text-[11px] text-muted-foreground">Write includes Read (Read is locked on while Write is on). Actions are independent of Read / Write.</p>
            </section>
            <Field label="Change reason · required" hint="1–1000 characters. Stored in the audit log."><Textarea value={reason} onChange={(e) => { setReason(e.target.value); }} /></Field>
            {message && <Banner tone={message.t}>{message.m}</Banner>}
            <div className="flex flex-wrap justify-end gap-2">{current && <Btn variant="danger" onClick={() => { setRevoke(true); }}>Revoke access…</Btn>}<Btn variant="primary" onClick={save}>Save changes</Btn></div>
          </div>
        </Card>
      </div>
      <Modal open={revoke} onClose={() => { setRevoke(false); }} title={`Revoke access — ${current?.id ?? "—"}`} footer={<><Btn onClick={() => { setRevoke(false); }}>Cancel</Btn><Btn variant="danger" onClick={() => { setRevoke(false); toast("Access revoked — user is now Inactive", "warn"); }}>Revoke</Btn></>}><p className="text-[13px]">Revoking sets “Valid until” to now. The user stays listed as Inactive.</p></Modal>
    </Page>
  );
}
