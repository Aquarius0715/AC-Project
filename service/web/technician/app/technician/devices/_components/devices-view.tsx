"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Banner, Btn, Card, Check, ConnBadge, cx, EmptyState, Field, Input, ListRow, Modal, Page, Search, Select, Textarea, Plain, ScrollX, SearchSelect } from "@ac/web/components/ui";
import { useT } from "@ac/web/components/I18n";
import { useAction } from "@ac/web/lib/useAction";
import { useUrlPatch } from "@ac/web/lib/useUrlPatch";
import type { ApiDeviceDetail, Metric } from "@ac/web/lib/devices";
import { connectionDot, deviceFieldText, deviceRefusal, FILTERS, filterOf, firmwareCardLook, firmwareSub, followFilter, operationTone, openAlerts, operationLabel, type EventRow, type Filter, type OperationRow, type TechDeviceRow, metricText, blankRegistration } from "@ac/web/lib/techDevices";
import type { ActionFailure } from "@ac/web/lib/actionMessage";
import { acknowledgeAlert, addResponseNote, bindDevice, calibrateSensor, checkDevice, registerDevice, updateFirmware } from "../actions";
import type { UnitSymbol } from "@ac/web/lib/contracts.gen";
import { codePoints } from "@ac/web/lib/text";
import { Icon } from "@ac/web/components/Icon";

export interface TechDevicesLive {
  rows: TechDeviceRow[]; canMaintain: boolean; canAcknowledge: boolean; events: boolean;
  register: { unitId: string; label: string; model: string; sensors: Metric[]; jobs: { id: string; label: string }[] }[];
  rebind: { unitId: string; label: string; jobId: string }[];
  device: null | {
    detail: ApiDeviceDetail; row: TechDeviceRow; jobId: string | null;
    tiles: { label: string; value: string; dot: string | null; sub: string; warn?: boolean }[];
    sensors: { id: string; metric: string; unit: UnitSymbol; stale: string; calibrated: string }[]; // the metric in words (IR499)
    unit: { name: string; place: string; model: string } | null; firmware: string[];
    firmwareCard: { tone: "primary" | "crit" | "ok"; title: string; status: string; text: string } | null;
    operations: OperationRow[]; calibrations: string[];
    events: EventRow[] | null;
    /** The events page of a device whose unit the technician has no assignment on (devices.events FORBIDDEN, IR94). */
    eventsLocked: boolean;
  };
}

const PLANNED_UNIT = "Planned unit";
const dot: Record<string, string> = { ok: "bg-ok", crit: "bg-crit", warn: "bg-warn", primary: "bg-primary", muted: "bg-line" };

/** IoT devices of the technician's assigned units (FR-T11) and one device's events (FR-T12): every write runs under the
unit's assigned job (IR94), one device operation at a time; events keep detection, evidence and response apart.
Texts in the user's display language; the times come formatted from the loader (IR287). */
export function TechDevicesView({ live }: Readonly<{ live: TechDevicesLive }>) {
  const t = useT();
  const nav = useUrlPatch();
  const router = useRouter();
  const [pending, run] = useAction();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<null | "register" | "rebind" | "calibrate" | "firmware" | "note">(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<string | null>(null);
  const [reg, setReg] = useState(() => blankRegistration(live.register));
  const [bind, setBind] = useState({ unitId: "", reason: "" });
  const [cal, setCal] = useState({ sensorId: "", reference: "", measured: "" });
  const [fw, setFw] = useState("");
  const [note, setNote] = useState({ eventId: "", text: "" });
  const dv = live.device;
  const counts = FILTERS.map(({ id: f, label }) => ({ f, label: t(label), n: live.rows.filter(filterOf(f)).length }));
  const shown = live.rows.filter(filterOf(filter)).filter((r) => !q || `${r.serial} ${r.id} ${r.unit}`.toLowerCase().includes(q.toLowerCase()));
  const open = (id: string) => { if (live.events) router.push(`/technician/devices/${id}`); else nav({ deviceId: id }); };
  const close = () => { setModal(null); setErrors({}); };
  const failed = (f: ActionFailure) => {
    setErrors(Object.fromEntries(Object.entries(f.fieldErrors).map(([k, v]) => [k, deviceFieldText(v, t)])));
    setRefused(deviceRefusal(f, t));
  };
  const closeRefused = () => { setRefused(null); close(); };
  // the assignment ended while a form was open (the page read again): nothing is sent, and the banner says why
  const jobEnded = () => { close(); setRefused(t("Device work runs under your assigned job on this unit — there is none now, so the device is read-only.")); };
  const isBusy = !!dv?.detail.activeOperation;
  useEffect(() => { // an operation starts on the scheduler and finishes with the device's answer or at its deadline (IR67)
    const timer = isBusy ? setInterval(() => { router.refresh(); }, 4000) : null;
    return () => { if (timer) clearInterval(timer); };
  }, [isBusy, router]);
  // a device registered on site is reserved for its planned unit until it is bound (D05, IR467): it is bound under the
  // job of that unit, and the device writes wait for the binding (IR722)
  const isFirst = !!dv && !dv.row.unitId;
  const canBind = live.canMaintain && !!dv?.jobId;
  const canWrite = canBind && !isFirst;
  const regUnit = live.register.find((u) => u.unitId === reg.unitId);

  const register = () => {
    const e: Record<string, string> = {};
    if (!/^[A-Za-z0-9-]{3,64}$/.test(reg.serial.trim())) e.serial = t("3–64 letters, digits or hyphens");
    // the unit and job must still be listed: after a refresh the chosen unit may have its device and leave the list
    if (!regUnit) e.unitId = t("Choose a unit");
    if (!regUnit?.jobs.some((j) => j.id === reg.jobId)) e.jobId = t("Choose the job");
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    run(() => registerDevice(reg.serial.trim(), reg.sensors, reg.unitId, reg.jobId), t("Device registered — bind it to the unit once it is installed"), closeRefused, failed);
  };
  const rebind = () => {
    const target = live.rebind.find((u) => u.unitId === bind.unitId);
    const e: Record<string, string> = {};
    if (!target) e.unitId = t("Choose a unit");
    if (bind.reason.trim().length === 0 || codePoints(bind.reason.trim()) > 1000) e.reason = t("A reason is required (1–1000 characters)");
    setErrors(e);
    if (Object.keys(e).length > 0 || !dv || !target) return;
    run(() => bindDevice(dv.detail.id, dv.detail.version, target.unitId, target.jobId, bind.reason), t(isFirst ? "Device bound to the unit — it is connected now" : "Device rebound — new sensor IDs issued"), closeRefused, failed);
  };
  const calibrate = () => {
    const s = dv?.detail.sensors.find((x) => x.id === cal.sensorId);
    const e: Record<string, string> = {};
    if (!s) e.sensorId = t("Choose a sensor");
    if (cal.reference.trim() === "" || !Number.isFinite(Number(cal.reference))) e.referenceValue = t("Enter a number");
    if (cal.measured.trim() === "" || !Number.isFinite(Number(cal.measured))) e.measuredValue = t("Enter a number");
    setErrors(e);
    if (Object.keys(e).length > 0 || !dv || !s) return;
    const jobId = dv.jobId;
    if (!jobId) { jobEnded(); return; }
    run(() => calibrateSensor(dv.detail.id, dv.detail.version, s.id, s.metric, s.unit, Number(cal.reference), Number(cal.measured), jobId), t("Calibration recorded — earlier readings unchanged"), closeRefused, failed);
  };
  const firmware = () => {
    const jobId = dv?.jobId;
    if (!dv || !jobId) { jobEnded(); return; }
    // the version must still be offered: after a refresh (an update finished) the list may no longer hold it
    if (!dv.firmware.includes(fw)) { setErrors({ firmwareVersion: t("Choose a version") }); return; }
    run(() => updateFirmware(dv.detail.id, dv.detail.version, fw, jobId), t("Firmware update to {version} requested", { version: fw }), closeRefused, failed);
  };
  const saveNote = () => {
    const event = dv?.events?.find((x) => x.id === note.eventId);
    if (!dv || !event || note.text.trim().length === 0 || codePoints(note.text.trim()) > 1000) { setErrors({ responseNote: t("A note of 1–1000 characters") }); return; }
    run(() => addResponseNote(dv.detail.id, event.id, event.version, note.text), t("Response note added — the device state is unchanged"), closeRefused, failed);
  };

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">{counts.map(({ f, label, n }) => (
          <Plain key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); const next = live.events ? null : followFilter(live.rows, f, dv?.row.id ?? null); if (next) nav({ deviceId: next }); }}
            className={cx("flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold", filter === f ? "border-ink bg-ink text-white" : "border-line bg-surface")}>
            {f !== "all" && <span className={cx("h-2 w-2 rounded-full", connectionDot(f))} />}{label} <span className="text-xs opacity-70">{n}</span>
          </Plain>
        ))}</div>
        <div className="flex flex-wrap items-center gap-2"><div className="w-64"><Search placeholder={t("Search serial, device or unit…")} value={q} onChange={setQ} /></div>
          {live.canMaintain && <Btn variant="primary" disabled={live.register.length === 0} onClick={() => { setReg(blankRegistration(live.register)); setErrors({}); setModal("register"); }}><Icon name="add" /> {t("Register device")}</Btn>}
          {/* why it is off, in words beside it: a tooltip never shows on a touch screen or on a disabled button (UI/UX loop R117) */}
          {live.canMaintain && live.register.length === 0 && <span className="text-[11px] text-muted-foreground">{t("Every assigned unit already has a device")}</span>}</div>
      </div>
      {refused && <Banner tone="crit">{refused}</Banner>}
      <div className="split-rev">
        {/* the list holds the units in the technician's scope; "your jobs only" was not true for an internal technician,
            whose devices then read "no assigned job on this unit" (IR920) */}
        <Card title={t("Devices — your units")} sub={t("the units you can see · device work needs an assigned job on the unit")} className="self-start">
          {shown.length === 0 ? <EmptyState title={t("No devices")}>{t(q || filter !== "all" ? "No device matches." : "No device on your assigned units yet.")}</EmptyState> : (
            <div className="flex flex-col gap-2">{shown.map((r) => (
              <ListRow key={r.id} selected={dv?.row.id === r.id} onClick={() => { open(r.id); }}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2"><b className="whitespace-nowrap text-[13px]">{r.serial}</b><span className="flex flex-wrap items-center justify-end gap-1"><ConnBadge s={r.conn} offlineTone="crit" />{r.tamper && <Badge tone="warn">{t("Tamper")}</Badge>}{r.connText && <span className="text-[10px] text-muted-foreground">{r.connText}</span>}</span></div>
                  <div className="truncate text-[11px] text-muted-foreground">{r.id.slice(0, 8)}</div>
                  <div className="flex justify-between gap-2 text-[11px] text-muted-foreground"><span className="truncate">{r.unit}</span><span>{t("fw {version}", { version: r.fw })}</span></div>
                </div>
              </ListRow>
            ))}</div>
          )}
        </Card>
        {dv ? (
          <Card>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h2 className="text-lg font-bold">{dv.row.serial}</h2><p className="text-xs text-muted-foreground">{dv.detail.id.slice(0, 8)} · {dv.row.unit} · {dv.jobId ? t("job {id} (your assignment)", { id: dv.jobId.slice(0, 8) }) : t("no assigned job on this unit")}</p></div>
                {live.events ? <Link href={`/technician/devices?deviceId=${dv.detail.id}`} className="rounded-control border border-line px-3 py-1.5 text-xs font-semibold"><Icon name="arrowLeft" /> {t("Device detail")}</Link>
                  : <Link href={`/technician/devices/${dv.detail.id}`} className="rounded-control border border-line px-3 py-1.5 text-xs font-semibold">{t("Device events")} <Icon name="arrowRight" /></Link>}
              </div>
              <div className="grid-fluid" style={{ ["--min" as string]: "150px" }}>
                {dv.tiles.map((tile) => (
                  <div key={tile.label} className={cx("rounded-xl border p-3", tile.warn ? "border-[#fdba74] bg-warn-soft/50" : "border-line")}>
                    <div className="text-[11px] text-muted-foreground">{tile.label}</div>
                    <div className="flex items-center gap-1.5 text-[15px] font-bold">{tile.dot && <span className={cx("h-2 w-2 rounded-full", dot[tile.dot])} />}<span className={tile.warn ? "text-warn" : ""}>{tile.value}</span></div>
                    <div className="text-[10px] text-muted-foreground">{tile.sub}</div>
                  </div>
                ))}
              </div>
              <BindingCard device={dv} canMaintain={live.canMaintain} canBind={canBind && !pending} canRebind={canWrite && !pending}
                onBind={() => { setBind({ unitId: dv.row.targetUnitId ?? "", reason: t("Installed on site") }); setErrors({}); setModal("rebind"); }}
                onRebind={() => { setBind({ unitId: "", reason: "" }); setErrors({}); setModal("rebind"); }} />
              {live.canMaintain && (
                <div className="grid-fluid" style={{ ["--min" as string]: "200px" }}>
                  {[
                    { label: t("Check connection"), sub: t("ping the device"), act: () => { const jobId = dv.jobId; if (jobId) run(() => checkDevice(dv.detail.id, dv.detail.version, jobId), t("Connection check requested"), closeRefused, failed); }, off: false },
                    { label: t("Calibrate sensor"), sub: t("reference vs measured"), act: () => { setCal({ sensorId: dv.detail.sensors[0]?.id ?? "", reference: "", measured: "" }); setErrors({}); setModal("calibrate"); }, off: dv.detail.sensors.length === 0 },
                    { label: t("Update firmware"), sub: firmwareSub(dv.detail.activeOperation?.kind === "firmware", dv.firmware, t), act: () => { setFw(dv.firmware.at(-1) ?? ""); setErrors({}); setModal("firmware"); }, off: dv.firmware.length === 0 },
                  ].map((a) => (
                    <Plain key={a.label} type="button" disabled={pending || isBusy || !canWrite || a.off} onClick={a.act} className="rounded-xl border border-line px-3 py-2 text-left hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-50">
                      <div className="text-[13px] font-semibold">{a.label}</div><div className="text-[11px] text-muted-foreground">{a.sub}</div>
                    </Plain>
                  ))}
                </div>
              )}
              {live.canMaintain && !dv.jobId && <p className="-mt-2 text-xs text-muted-foreground">{t("Device work runs under your assigned job on this unit — there is none now, so the device is read-only.")}</p>}
              {dv.detail.activeOperation && <p className="-mt-2 text-xs text-muted-foreground">{t("One device operation at a time ({operation}) — the others wait; control commands are locked during an update.", { operation: operationLabel(dv.detail.activeOperation, t) })}</p>}
              {dv.firmwareCard && (
                <div className={cx("rounded-xl border p-3", firmwareCardLook(dv.firmwareCard.tone))}>
                  <div className="flex items-center justify-between gap-2"><b className="text-[13px]">{dv.firmwareCard.title}</b><Badge tone={dv.firmwareCard.tone}>{dv.firmwareCard.status}</Badge></div>
                  {dv.firmwareCard.tone === "primary" && <div className="mt-2 h-1.5 rounded-full bg-primary" />}
                  <p className="mt-1 text-[11px] text-muted-foreground">{dv.firmwareCard.text}</p>
                </div>
              )}
              {live.events && dv.eventsLocked ? (
                <Banner>{t("Device events open while you have an assignment on {unit}. Ask HQ or your coordinator if you need them now.", { unit: dv.unit?.name ?? t("this unit") })}</Banner>
              ) : null}{!(live.events && dv.eventsLocked) && dv.events && (
                <div>
                  <div className="mb-2 flex items-baseline gap-2"><b className="text-[15px]">{t("Device events")}</b><span className="text-xs text-muted-foreground">{t("connection, power and tamper are separate events")}</span></div>
                  {dv.events.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No device events.")}</p> : (
                    <ScrollX className="rounded-xl border border-line"><table className="w-full min-w-[560px] text-[13px] [&_td]:pr-3 [&_th]:pr-3">
                      <thead className="bg-surface2 text-left text-[11px] uppercase text-muted-foreground"><tr><th className="px-3 py-2">{t("Time")}</th><th>{t("Event")}</th><th>{t("Detail")}</th><th>{t("Recovery / response")}</th></tr></thead>
                      <tbody>{dv.events.map((e) => (
                        <tr key={e.id} className="border-t border-line align-top">
                          <td className="px-3 py-2 text-xs text-muted-foreground">{e.time}</td><td className="py-2"><Badge tone={e.tone === "muted" ? "muted" : e.tone}>{e.type}</Badge></td>
                          <td className="py-2">{e.detail}{e.notes.map((n) => <div key={n} className="flex items-center gap-1 text-[11px] text-muted-foreground"><Icon name="edit" />{n}</div>)}</td>
                          <td className="py-2 pr-3 text-xs">{e.recovery}</td>
                        </tr>
                      ))}</tbody>
                    </table></ScrollX>
                  )}
                  {dv.events.length > 0 && (live.canMaintain || live.canAcknowledge) && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {live.canMaintain && <Btn size="sm" disabled={pending || !canWrite} onClick={() => { setNote({ eventId: dv.events?.[0]?.id ?? "", text: "" }); setErrors({}); setModal("note"); }}>{t("Add response note…")}</Btn>}
                      {live.canAcknowledge && openAlerts(dv.events).map((a) => {
                        return (
                          <Plain touch key={a.id} type="button" disabled={pending} className="text-[13px] font-semibold text-primary disabled:opacity-50"
                            onClick={() => { run(() => acknowledgeAlert(a.id, a.version), t("Alert acknowledged — the tamper state stays until the device reports it clear"), closeRefused, failed); }}>{t("Acknowledge {type} alert {id}", { type: a.type, id: a.id.slice(0, 8) })} <Icon name="arrowRight" /></Plain>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}{!(live.events && dv.eventsLocked) && !dv.events && (
                <>
                  <div>
                    <b className="text-[15px]">{t("Sensors ({n}) · from the IoT model", { n: dv.sensors.length })}</b>
                    {dv.sensors.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("This device has no sensors.")}</p> : (
                      <ScrollX className="mt-2 rounded-xl border border-line"><table className="w-full min-w-[420px] text-[13px] [&_td]:pr-3 [&_th]:pr-3">
                        <thead className="bg-surface2 text-left text-[11px] uppercase text-muted-foreground"><tr><th className="px-3 py-2">{t("Metric")}</th><th>{t("Unit")}</th><th>{t("Stale after")}</th><th>{t("Last calibrated")}</th><td /></tr></thead>
                        <tbody>{dv.sensors.map((s) => (
                          <tr key={s.id} className="border-t border-line"><td className="px-3 py-2 font-semibold">{s.metric}</td><td>{s.unit}</td><td>{s.stale}</td><td className="text-xs">{s.calibrated}</td>
                            <td className="pr-3 text-right">{live.canMaintain && <Btn size="sm" disabled={pending || isBusy || !canWrite} onClick={() => { setCal({ sensorId: s.id, reference: "", measured: "" }); setErrors({}); setModal("calibrate"); }}>{t("Calibrate…")}</Btn>}</td></tr>
                        ))}</tbody>
                      </table></ScrollX>
                    )}
                  </div>
                  <div>
                    <b className="text-[15px]">{t("Operation history")}</b>
                    {dv.operations.length === 0 ? <p className="text-[13px] text-muted-foreground">{t(live.canMaintain && dv.jobId ? "No operations yet." : "Shown for your assigned job on this unit.")}</p> : (
                      <ScrollX className="mt-2 rounded-xl border border-line"><table className="w-full min-w-[420px] text-[13px] [&_td]:pr-3 [&_th]:pr-3">
                        <thead className="bg-surface2 text-left text-[11px] uppercase text-muted-foreground"><tr><th className="px-3 py-2">{t("Kind")}</th><th>{t("Started")}</th><th>{t("Detail")}</th><th>{t("Status")}</th></tr></thead>
                        <tbody>{dv.operations.map((o) => (
                          <tr key={o.id} className="border-t border-line"><td className="px-3 py-2 font-semibold">{o.kind}</td><td className="text-xs">{o.time}</td><td className="text-xs">{o.detail}</td>
                            <td className="pr-3"><Badge tone={operationTone(o.status)}>{o.statusText}</Badge></td></tr>
                        ))}</tbody>
                      </table></ScrollX>
                    )}
                  </div>
                  <div>
                    <b className="text-[15px]">{t("Calibration history")}</b>
                    <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-2 text-xs text-muted-foreground">{dv.calibrations.length === 0 ? t("No calibrations recorded.") : dv.calibrations.map((c, i) => <div key={i}>{c}</div>)}</div>
                  </div>
                </>
              )}
            </div>
          </Card>
        ) : <Card title={t("Device")}><EmptyState title={t("No device selected")}>{t("Choose a device from the list.")}</EmptyState></Card>}
      </div>
      <Modal open={modal === "register"} onClose={close} title={t("Register device")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={register}>{t("Register")}</Btn></>}>
        <p className="-mt-1 text-xs text-muted-foreground">{t("Registering reserves the device for this unit; Bind connects it once it is installed.")}</p>
        <Field label={t("Serial number · required")} hint={reg.serial.trim() ? t("Trimmed and upper-cased before the uniqueness check → {serial}.", { serial: reg.serial.trim().toUpperCase() }) : t("Trimmed and upper-cased before the uniqueness check.")} error={errors.serial}><Input value={reg.serial} maxLength={64} placeholder="AC-002" onChange={(e) => { setReg({ ...reg, serial: e.target.value }); }} /></Field>
        <Field label={t(PLANNED_UNIT)} hint={`${t("Only units of your active assignments without a device are listed.")}${regUnit ? ` ${t("Model: {model}.", { model: regUnit.model })}` : ""}`} error={errors.unitId}>
          <SearchSelect label={t(PLANNED_UNIT)} placeholder={live.register.length === 0 ? t("No unit without a device") : undefined} value={reg.unitId} onChange={(v) => { const u = live.register.find((x) => x.unitId === v); setReg({ ...reg, unitId: v, sensors: [], jobId: u?.jobs[0]?.id ?? "" }); }}
            options={live.register.map((u) => ({ id: u.unitId, label: u.label }))} />
        </Field>
        <div><p className="mb-1 flex justify-between text-xs font-semibold"><span>{t("Sensor types")}</span><span className="font-normal text-muted-foreground">{t("Only metrics in the unit’s capability")}</span></p>
          <div className="flex flex-wrap gap-2">{(regUnit?.sensors ?? []).map((m) => <Check key={m} label={metricText(m, t)} checked={reg.sensors.includes(m)} onChange={(v) => { setReg({ ...reg, sensors: v ? [...reg.sensors, m] : reg.sensors.filter((x) => x !== m) }); }} />)}{regUnit?.sensors.length === 0 && <span className="text-xs text-muted-foreground">{t("The model defines no sensors.")}</span>}</div>
          {errors.sensorTypes && <p className="mt-1 flex items-center gap-1 text-xs text-crit"><Icon name="error" />{errors.sensorTypes}</p>}</div>
        <Field label={t("Job · required")} error={errors.jobId}><Select value={reg.jobId} onChange={(e) => { setReg({ ...reg, jobId: e.target.value }); }}>{(regUnit?.jobs ?? []).map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}</Select></Field>
        <Banner>{t("After registering, run “Check connection”. The device stays Unknown until its first heartbeat.")}</Banner>
      </Modal>
      <Modal open={modal === "rebind"} onClose={close} title={t(isFirst ? "Bind device" : "Rebind device")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={rebind}>{t(isFirst ? "Bind" : "Rebind")}</Btn></>}>
        <Field label={t(isFirst ? PLANNED_UNIT : "New unit")} error={errors.unitId}><SearchSelect label={t(isFirst ? PLANNED_UNIT : "New unit")} placeholder={t("Select…")} value={bind.unitId} onChange={(v) => { setBind({ ...bind, unitId: v }); }} options={live.rebind.filter((u) => u.unitId !== dv?.row.unitId).map((u) => ({ id: u.unitId, label: u.label }))} /></Field>
        <Field label={t("Reason (required)")} error={errors.reason}><Textarea value={bind.reason} maxLength={1000} onChange={(e) => { setBind({ ...bind, reason: e.target.value }); }} /></Field>
        <p className="text-[11px] text-muted-foreground">{t("History stays with the previous binding; the device gets new sensor IDs on the new unit.")}</p>
      </Modal>
      <Modal open={modal === "calibrate"} onClose={close} title={t("Calibrate sensor")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={calibrate}>{t("Record calibration")}</Btn></>}>
        <Field label={t("Sensor")} error={errors.sensorId ?? errors.unit ?? errors.metric}><Select value={cal.sensorId} onChange={(e) => { setCal({ ...cal, sensorId: e.target.value }); }}>{dv?.detail.sensors.map((s) => <option key={s.id} value={s.id}>{metricText(s.metric, t)} ({s.unit})</option>)}</Select></Field>
        <div className="grid-fluid" style={{ ["--min" as string]: "140px" }}>
          <Field label={t("Reference value")} error={errors.referenceValue}><Input inputMode="decimal" value={cal.reference} onChange={(e) => { setCal({ ...cal, reference: e.target.value }); }} /></Field>
          <Field label={t("Measured value")} error={errors.measuredValue}><Input inputMode="decimal" value={cal.measured} onChange={(e) => { setCal({ ...cal, measured: e.target.value }); }} /></Field>
        </div>
        <p className="text-[11px] text-muted-foreground">{t("Recorded now as a demo calibration in the sensor’s unit; earlier readings are not rewritten.")}</p>
      </Modal>
      <Modal open={modal === "firmware"} onClose={close} title={t("Update firmware")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending || !fw} onClick={firmware}>{t("Start update")}</Btn></>}>
        <Field label={t("Target version")} error={errors.firmwareVersion}><SearchSelect label={t("Target version")} value={fw} onChange={setFw} options={(dv?.firmware ?? []).map((v) => ({ id: v, label: v }))} /></Field>
        <p className="text-[11px] text-muted-foreground">{t("Only supported versions from the model are offered. Only an online device accepts an update; a failure keeps {version}.", { version: dv?.detail.firmwareVersion ?? "—" })}</p>
      </Modal>
      <Modal open={modal === "note"} onClose={close} title={t("Add response note")} footer={<><Btn onClick={close}>{t("Cancel")}</Btn><Btn variant="primary" disabled={pending} onClick={saveNote}>{t("Add note")}</Btn></>}>
        <Field label={t("Event")}><Select value={note.eventId} onChange={(e) => { setNote({ ...note, eventId: e.target.value }); }}>{dv?.events?.map((e) => <option key={e.id} value={e.id}>{e.time} · {e.type}</option>)}</Select></Field>
        <Field label={t("What you checked or did")} error={errors.responseNote}><Textarea value={note.text} maxLength={1000} onChange={(e) => { setNote({ ...note, text: e.target.value }); }} /></Field>
        <p className="text-[11px] text-muted-foreground">{t("A note does not change the device’s physical state or clear its alert.")}</p>
      </Modal>
    </Page>
  );
}

type DeviceShown = NonNullable<TechDevicesLive["device"]>;
/** Where the device is: its bound unit, or a device registered on site that waits for Bind… on its planned unit
(D05, IR467, IR722); a bound one is moved by Rebind…. */
function BindingCard({ device, canMaintain, canBind, canRebind, onBind, onRebind }: Readonly<{
  device: DeviceShown; canMaintain: boolean; canBind: boolean; canRebind: boolean; onBind: () => void; onRebind: () => void;
}>) {
  const t = useT();
  const isFirst = !device.row.unitId;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
      <div className="text-[13px]"><div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{t(isFirst ? "Not bound yet" : "Bound to unit")}</div>
        {device.unit ? <><b>{device.unit.name}</b><div className="text-xs text-muted-foreground">{device.unit.place} · {t("model {model}", { model: device.unit.model })}{device.jobId ? ` · ${t("job {id}", { id: device.jobId.slice(0, 8) })}` : ""}</div></> : <b>{device.row.unit}</b>}
        {isFirst && <div className="text-xs text-muted-foreground">{t("Registered only: bind it once it is installed, then the unit's data and controls use it.")}</div>}</div>
      {canMaintain && (isFirst
        ? <Btn size="sm" variant="primary" disabled={!canBind} onClick={onBind}>{t("Bind…")}</Btn>
        : <Btn size="sm" disabled={!canRebind} onClick={onRebind}>{t("Rebind…")}</Btn>)}
    </div>
  );
}
