// HQ device registry (FR-A04, FR-A20, DATA_SOURCE=API): capabilities, devices with their histories and firmware
// campaigns projected for /admin/devices. Pure code shared by the Server Component and the client view; Vitest covers
// it. Texts in the display language (`i` / `t`, IR295); instants in the user's display time zone, and a campaign's
// start is typed there (NFR-08), while its install window stays the device's local time. Metric and status codes
// stay codes where the API shows them.
import { EN, showTime, translator, zonedInstant, type I18n, type T, textOf } from "@ac/web/lib/i18n";
import type { OpInput } from "@ac/web/lib/opTypes";
import type { UnitSymbol } from "@ac/web/lib/contracts.gen";
import { byText } from "@ac/web/lib/order";
import { z } from "@ac/web/lib/zod";
import { codePoints, wrapped } from "@ac/web/lib/text";

const KL = "Asia/Kuala_Lumpur";

const en = translator("en");
export type Mode = "cool" | "dry" | "fan";
export type Fan = "low" | "mid" | "high";
export const metrics = ["temperature", "humidity", "co2", "pm25", "power", "vibration", "refrigerant_pressure", "compressor_cycles", "airflow_drop", "heartbeat_gap"] as const;
export type Metric = (typeof metrics)[number];
/** A metric as a form or request value (for Server Actions to validate with). */
export const metricSchema = z.enum(metrics);
export type Connection = "online" | "offline" | "unknown" | "connecting" | "error";

/** A node ID as the firmware sends it in its topics, smarthome/ac/<node>/…: 1–64 letters, digits, hyphens or underscores,
matched exactly (IR635). */
const mqttNodeSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** What a form sends for a node ID: the trimmed text, or null for none (empty clears it); undefined when it is malformed. */
export function mqttNodeValue(raw: string): string | null | undefined {
  const node = raw.trim();
  if (node === "") return null;
  return mqttNodeSchema.safeParse(node).success ? node : undefined;
}

/** The fixed unit of each metric (DD-A04 boundary cases). */
export const metricUnit: Record<Metric, UnitSymbol> = {
  temperature: "°C", humidity: "%", co2: "ppm", pm25: "µg/m³", power: "kW", vibration: "mm/s", refrigerant_pressure: "kPa", compressor_cycles: "cycles/h",
  airflow_drop: "%", heartbeat_gap: "min",
};
export const modes: Mode[] = ["cool", "dry", "fan"];
export const fans: Fan[] = ["low", "mid", "high"];

/** Capability of service-contracts.ts: the air conditioner model (DEC-105: its sensors and firmware live in the IoT model). */
export interface ApiCapability {
  id: string; version: number; updatedAt: string; manufacturer: string; model: string; control: boolean; modeControl: boolean; fanControl: boolean;
  temperature: { min: number; max: number; step: number } | null; modes: Mode[]; fanLevels: Fan[]; ventilation: boolean; ventilationLevels: Fan[];
}
/** IoTModel of service-contracts.ts (DEC-105): what a device of the model measures and the firmware it can be updated to. */
export interface ApiIoTModel {
  id: string; version: number; updatedAt: string; manufacturer: string; model: string;
  sensors: { metric: Metric; unit: UnitSymbol; staleAfterSeconds: number; boundaryId: string | null }[]; firmwareCandidates: string[];
}
/** The unit fields this screen needs (UnitSummary). */
export interface ApiUnitLite { id: string; displayName: string; modelId: string; iotModelId?: string | null; customerOrgId: string; archived: boolean }
/** Device / DeviceDetail of service-contracts.ts. */
export interface ApiDevice {
  id: string; version: number; unitId: string | null; serial: string; connection: Connection; lastSeenAt: string | null; firmwareVersion: string;
  targetUnitId?: string | null; // the unit chosen at registration: devices.bind connects it (D05)
  mqttNode?: string | null; // the node ID the device's ESP32 sends in its MQTT topics: the IoT bridge feeds the device by it (IR635)
  iotModelId?: string | null; // the IoT model the device was registered with (DEC-105)
  iotModelVersion?: number | null; // the version of that IoT model at the registration
  powerSignal: "unknown" | "on" | "off"; tamper: "clear" | "detected"; sensors: { id: string; metric: Metric; unit: UnitSymbol; staleAfterSeconds: number; calibratedAt: string | null }[];
}
export interface ApiDeviceOperation { id: string; kind: "check" | "calibrate" | "firmware"; status: "queued" | "running" | "succeeded" | "failed"; targetVersion: string | null; failureCode: string | null; createdAt: string; finishedAt: string | null }
export type ApiDeviceDetail = ApiDevice & { calibrationRefs: string[]; activeOperation: ApiDeviceOperation | null };
export interface ApiCalibration { id: string; sensorId: string; metric: Metric; unit: UnitSymbol; referenceValue: number; measuredValue: number; calibratedAt: string; actorId: string }
export interface ApiCampaign {
  id: string; version: number; modelId: string; fromVersions: string[]; targetVersion: string; deviceIds: string[]; waves: { label: string; percent: number }[];
  window: { startLocal: string; endLocal: string }; autoPauseFailurePercent: number; startAt: string; state: "scheduled" | "running" | "paused" | "aborted" | "completed";
  checksum: string; createdAt: string; createdByMembershipId: string | null;
  progress: { succeeded: number; installing: number; pending: number; failed: number; skipped: number };
  results: { deviceId: string; waveIndex: number; status: "pending" | "installing" | "succeeded" | "failed" | "skipped"; reasonKey: string | null; at: string | null }[]; reason: string | null;
}

export const klTime = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { timeZone: KL, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", "");

export interface ModelRow { id: string; version: number; name: string; used: string; inUse: boolean; ventilation: boolean; updated: string; cap: ApiCapability }
/** A row of the IoT model list: the model and how many units and devices use it. */
export interface IoTModelRow { id: string; version: number; name: string; used: string; inUse: boolean; updated: string; model: ApiIoTModel }

export function modelRows(caps: ApiCapability[], units: ApiUnitLite[], devices: ApiDevice[], i: I18n = EN): ModelRow[] {
  const { t } = i;
  return caps.map((k) => {
    const mine = units.filter((u) => u.modelId === k.id && !u.archived);
    const ids = new Set(mine.map((u) => u.id));
    const devs = devices.filter((d) => !!d.unitId && ids.has(d.unitId)).length;
    return {
      id: k.id, version: k.version, name: `${k.manufacturer} ${k.model}`, ventilation: k.ventilation, updated: showTime(k.updatedAt, i.display), cap: k,
      inUse: mine.length > 0, // the server refuses to delete it (error.modelInUse); Delete is off up front (UI/UX loop R133)
      used: `${t(mine.length === 1 ? "1 unit" : "{n} units", { n: mine.length })} · ${t(devs === 1 ? "1 device" : "{n} devices", { n: devs })}`,
    };
  });
}

export function iotModelRows(models: ApiIoTModel[], units: ApiUnitLite[], devices: ApiDevice[], i: I18n = EN): IoTModelRow[] {
  const { t } = i;
  return models.map((k) => {
    const mine = units.filter((u) => u.iotModelId === k.id && !u.archived).length;
    const devs = devices.filter((d) => d.iotModelId === k.id).length;
    return {
      id: k.id, version: k.version, name: `${k.manufacturer} ${k.model}`, updated: showTime(k.updatedAt, i.display), model: k,
      inUse: mine > 0 || devs > 0, // units or devices on it: the server refuses the delete (UI/UX loop R133)
      used: `${t(mine === 1 ? "1 unit" : "{n} units", { n: mine })} · ${t(devs === 1 ? "1 device" : "{n} devices", { n: devs })}`,
    };
  });
}

/** The editable capability form (DD-A04 fields). Numbers stay strings until saved. */
export interface CapabilityDraft {
  manufacturer: string; model: string; control: boolean; modeControl: boolean; fanControl: boolean; temperatureOn: boolean; min: string; max: string; step: string;
  modes: Mode[]; fanLevels: Fan[]; ventilation: boolean; ventilationLevels: Fan[]; changeReason: string;
}

export function capabilityDraft(k?: ApiCapability): CapabilityDraft {
  return {
    manufacturer: k?.manufacturer ?? "", model: k?.model ?? "", control: k?.control ?? false, modeControl: k?.modeControl ?? false, fanControl: k?.fanControl ?? false,
    temperatureOn: !!k?.temperature, min: String(k?.temperature?.min ?? 16), max: String(k?.temperature?.max ?? 30), step: String(k?.temperature?.step ?? 1),
    modes: k?.modes ?? [], fanLevels: k?.fanLevels ?? [], ventilation: k?.ventilation ?? false, ventilationLevels: k?.ventilationLevels ?? [], changeReason: "",
  };
}

const toNumber = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** The temperature range of a model: min below max (both numbers), and a step that fits in it. */
function temperatureError(d: CapabilityDraft, t: T): string | null {
  const [min, max, step] = [toNumber(d.min), toNumber(d.max), toNumber(d.step)];
  if (Number.isNaN(min) || Number.isNaN(max) || min >= max) return t("min must be below max");
  return step > 0 && step <= max - min ? null : t("0 < step ≤ max − min");
}
/** The manufacturer and model of an aircon or IoT model: 1–120 characters each. */
function identityErrors(d: { manufacturer: string; model: string }, t: T): Record<string, string> {
  const e: Record<string, string> = {};
  if (codePoints(d.manufacturer.trim()) === 0 || codePoints(d.manufacturer.trim()) > 120) e.manufacturer = t("1–120 characters");
  if (codePoints(d.model.trim()) === 0 || codePoints(d.model.trim()) > 120) e.model = t("1–120 characters");
  return e;
}
/** The capability rules of DD-A04 (boundary cases) checked before capabilities.save; the API checks them again. */
export function capabilityErrors(d: CapabilityDraft, update: boolean, t: T = en): Record<string, string> {
  const e = identityErrors(d, t);
  if ((d.modeControl || d.fanControl || d.temperatureOn) && !d.control) e.control = t("Mode, fan or temperature control needs power control");
  if (d.modeControl && d.modes.length === 0) e.modes = t("Choose at least one mode");
  if (d.fanControl && d.fanLevels.length === 0) e.fanLevels = t("Choose at least one fan level");
  const temperature = d.temperatureOn ? temperatureError(d, t) : null;
  if (temperature) e.temperature = temperature;
  if (d.ventilation && (d.ventilationLevels.length === 0 || !d.ventilationLevels.includes("low"))) e.ventilationLevels = t("Ventilation levels must include Low");
  if (update && (codePoints(d.changeReason.trim()) === 0 || codePoints(d.changeReason.trim()) > 1000)) e.changeReason = t("A reason is required (1–1000 characters)");
  return e;
}

/** The capabilities.save input (Save<Capability> & {changeReason}); sensor units and boundaries are derived (IR11/12). */
export function capabilityInput(d: CapabilityDraft, id?: string): OpInput<"capabilities.save"> {
  return {
    ...(id && { id, changeReason: d.changeReason.trim() }),
    manufacturer: d.manufacturer.trim(), model: d.model.trim(), control: d.control, modeControl: d.modeControl, fanControl: d.fanControl,
    temperature: d.temperatureOn ? { min: toNumber(d.min), max: toNumber(d.max), step: toNumber(d.step) } : null,
    modes: d.modeControl ? d.modes : [], fanLevels: d.fanControl ? d.fanLevels : [], ventilation: d.ventilation, ventilationLevels: d.ventilation ? d.ventilationLevels : [],
  };
}

const CAPABILITY_PARTS: [string, (d: CapabilityDraft) => unknown][] = [
  ["identity", (d) => [d.manufacturer.trim(), d.model.trim()]], ["controls", (d) => [d.control, d.modeControl, d.fanControl, d.temperatureOn]],
  ["temperature", (d) => (d.temperatureOn ? [toNumber(d.min), toNumber(d.max), toNumber(d.step)] : null)], ["modes", (d) => [...d.modes].toSorted(byText)], ["fan levels", (d) => [...d.fanLevels].toSorted(byText)],
  ["ventilation levels", (d) => [d.ventilation, [...d.ventilationLevels].toSorted(byText)]],
];
/** What a model's draft changes against its saved capability (Figma Admin 106:3 “1 change · ventilation levels”); the
change reason is not a change. */
export function capabilityChanges(d: CapabilityDraft, saved: CapabilityDraft, t: T = en): string[] {
  return CAPABILITY_PARTS.filter(([, f]) => JSON.stringify(f(d)) !== JSON.stringify(f(saved))).map(([k]) => t(k));
}

/** The editable IoT model form (DEC-105): identity, the sensors and the firmware candidates. Numbers stay strings until saved. */
export interface IoTModelDraft { manufacturer: string; model: string; sensors: { metric: Metric; staleAfterSeconds: string }[]; firmware: string[]; changeReason: string }

export function iotModelDraft(k?: ApiIoTModel): IoTModelDraft {
  return {
    manufacturer: k?.manufacturer ?? "", model: k?.model ?? "", changeReason: "",
    sensors: (k?.sensors ?? []).map((s) => ({ metric: s.metric, staleAfterSeconds: String(s.staleAfterSeconds) })), firmware: [...(k?.firmwareCandidates ?? [])],
  };
}

/** The IoT model rules of DD-A04 checked before iotModels.save; the API checks them again. */
export function iotModelErrors(d: IoTModelDraft, update: boolean, t: T = en): Record<string, string> {
  const e = identityErrors(d, t);
  const seen = new Set<string>();
  for (const s of d.sensors) {
    if (seen.has(s.metric)) e.sensors = t("One sensor per metric ({metric} twice)", { metric: s.metric });
    seen.add(s.metric);
    const v = toNumber(s.staleAfterSeconds);
    if (!(Number.isSafeInteger(v) && v >= 10 && v <= 86_400)) e.sensors = t("Stale after must be 10–86400 seconds");
  }
  if (d.firmware.some((x) => x.length > 32)) e.firmware = t("Firmware versions are at most 32 characters");
  if (update && (codePoints(d.changeReason.trim()) === 0 || codePoints(d.changeReason.trim()) > 1000)) e.changeReason = t("A reason is required (1–1000 characters)");
  return e;
}

/** The iotModels.save input (Save<IoTModel> & {changeReason}); sensor units and boundaries are derived (IR11/12). */
export function iotModelInput(d: IoTModelDraft, id?: string): OpInput<"iotModels.save"> {
  return {
    ...(id && { id, changeReason: d.changeReason.trim() }),
    manufacturer: d.manufacturer.trim(), model: d.model.trim(),
    sensors: d.sensors.map((s) => ({ metric: s.metric, unit: metricUnit[s.metric], staleAfterSeconds: toNumber(s.staleAfterSeconds), boundaryId: s.metric === "power" ? "ac_input_electricity" : null })),
    firmwareCandidates: [...new Set(d.firmware.map((x) => x.trim()).filter(Boolean))],
  };
}

const IOT_MODEL_PARTS: [string, (d: IoTModelDraft) => unknown][] = [
  ["identity", (d) => [d.manufacturer.trim(), d.model.trim()]], ["sensors", (d) => d.sensors.map((x) => [x.metric, toNumber(x.staleAfterSeconds)])],
  ["firmware candidates", (d) => d.firmware],
];
/** What an IoT model's draft changes against its saved version; the change reason is not a change. */
export function iotModelChanges(d: IoTModelDraft, saved: IoTModelDraft, t: T = en): string[] {
  return IOT_MODEL_PARTS.filter(([, f]) => JSON.stringify(f(d)) !== JSON.stringify(f(saved))).map(([k]) => t(k));
}

/** A firmware candidate to add: trimmed, 1–32 characters and not listed yet; otherwise the reason. */
export function firmwareProblem(v: string, listed: string[], t: T = en): string | null {
  const x = v.trim();
  if (!x) return t("Enter a version");
  if (x.length > 32) return t("Firmware versions are at most 32 characters");
  return listed.includes(x) ? t("{v} is already a candidate", { v: x }) : null;
}

/** `unit` names the bound unit; a device not bound yet says so with its planned unit (`targetUnitId`, D05, IR467). */
export interface DeviceRow { id: string; version: number; serial: string; unitId: string | null; iotModelId: string | null; targetUnitId: string | null; unit: string; conn: Connection; fw: string; tamper: boolean; power: string }

export function deviceRows(devices: ApiDevice[], units: ApiUnitLite[], t: T = en): DeviceRow[] {
  const name = new Map(units.map((u) => [u.id, u.displayName]));
  // an unbound device: the unit it is planned for, or none
  const planned = (target: string | null) => (target ? t("Not bound yet — planned for {unit}", { unit: name.get(target) ?? t("unit") }) : t("Unbound"));
  return devices.map((d) => {
    return {
      id: d.id, version: d.version, serial: d.serial, unitId: d.unitId, iotModelId: d.iotModelId ?? null, targetUnitId: d.targetUnitId ?? null, conn: d.connection, fw: d.firmwareVersion,
      unit: d.unitId ? name.get(d.unitId) ?? t("unit") : planned(d.targetUnitId ?? null),
      tamper: d.tamper === "detected", power: d.powerSignal,
    };
  });
}

export interface CampaignRow { id: string; version: number; model: string; versions: string; state: ApiCampaign["state"]; devices: number; start: string; createdBy: string | null; c: ApiCampaign }
/** The campaigns with their model and start; createdBy is the scheduling member's name where the session may read the
members (IR344). */
export function campaignRows(cs: ApiCampaign[], caps: readonly { id: string; manufacturer: string; model: string }[], i: I18n = EN, people = new Map<string, string>()): CampaignRow[] {
  const { t } = i;
  const model = new Map(caps.map((k) => [k.id, `${k.manufacturer} ${k.model}`]));
  return cs.map((c) => {
    return {
      id: c.id, version: c.version, model: model.get(c.modelId) ?? t("model"), versions: `${c.fromVersions.join(", ") || t("any")} → ${c.targetVersion}`, state: c.state,
      devices: c.deviceIds.length, start: showTime(c.startAt, i.display), createdBy: c.createdByMembershipId ? people.get(c.createdByMembershipId) ?? null : null, c,
    };
  });
}

/** The signed artifact digest as Figma Admin 04-9 shows it: "sha256 9f3c…a1". */
export function shortChecksum(sum: string): string {
  const [algo = "", hex = ""] = sum.includes(":") ? sum.split(":", 2) : ["", sum];
  return `${wrapped(algo, "", " ")}${hex.length > 8 ? `${hex.slice(0, 4)}…${hex.slice(-2)}` : hex}`;
}

/** The campaign's facts above its waves (Figma Admin 04-9): model and versions with the signed digest, the install
window in device local time, the auto-pause share, the start and when it was scheduled. */
export function campaignFacts(r: CampaignRow, i: I18n = EN): [string, string][] {
  const { t } = i;
  return [
    [t("Model / version"), `${r.model} · ${r.versions} (${t("signed")}, ${shortChecksum(r.c.checksum)})`],
    [t("Window"), t("{from}–{to} device local time", { from: r.c.window.startLocal, to: r.c.window.endLocal })],
    [t("Auto-pause"), t("failure rate > {n} % in a wave", { n: r.c.autoPauseFailurePercent })],
    [t("Starts"), r.start],
    [t("Created"), [r.createdBy, showTime(r.c.createdAt, i.display)].filter(Boolean).join(" · ")],
  ];
}

/** Why the runner skipped or failed a device (FirmwareCampaignResult.reasonKey, IR339), worded as Figma Admin 04-9. */
const RESULT_REASON: Record<string, string> = {
  "errors.device_busy": "Skipped — the unit is busy (an operation, command, diagnostic run or restriction)",
  "errors.device_offline": "Skipped — offline",
  "errors.tamper_unresolved": "Skipped — open tamper event",
  "errors.device_unbound": "Skipped — no longer bound to a unit",
  "errors.other_model": "Skipped — now on a unit of another model",
  "errors.install_failed": "Failed — the device reported an error; the old version is kept",
  "errors.install_timeout": "Failed — no answer within 60 s; the old version is kept",
};
export function resultReason(key: string | null, t: T = en): string {
  return key ? textOf(RESULT_REASON, key, t) ?? key.replace(/^errors?\./, "").replaceAll('_', " ") : "";
}

/** Each wave's state for its chip: Done once 95 % of its devices succeeded (BR-A20), the first wave that has not is
the campaign's current one (running, paused or aborted with it), later ones wait; nothing runs before the start. */
export type WaveState = "done" | "running" | "paused" | "aborted" | "waiting";
export function waveStates(c: Pick<ApiCampaign, "waves" | "results" | "state">): WaveState[] {
  let isCurrent = true;
  return c.waves.map((_, n) => {
    const inWave = c.results.filter((r) => r.waveIndex === n);
    if (inWave.filter((r) => r.status === "succeeded").length * 100 >= 95 * inWave.length && c.state !== "scheduled") return "done";
    if (!isCurrent || c.state === "scheduled") return "waiting";
    isCurrent = false;
    return c.state === "completed" ? "done" : c.state;
  });
}

/** The firmware campaign form (DD-A20): waves ascend and end at 100 %, auto-pause 1–50 %, start ≥ 24 h ahead. The start
is a datetime-local value in the user's display time zone (NFR-08); the window is the device's local time. The wave
labels are stored with the campaign, so they stay English data; the screen words each wave itself. */
export interface CampaignDraft { modelId: string; targetVersion: string; deviceIds: string[]; waves: string; startLocal: string; endLocal: string; autoPause: string; startAt: string }
export function parseWaves(s: string): { label: string; percent: number }[] | null {
  const ps = s.split(",").map((x) => Number(x.replace("%", "").trim()));
  if (ps.length === 0 || ps.some((p) => !Number.isSafeInteger(p) || p < 1 || p > 100)) return null;
  for (let i = 1; i < ps.length; i++) if ((ps.at(i) ?? 0) <= (ps.at(i - 1) ?? 0)) return null;
  return ps.at(-1) === 100 ? ps.map((p, i) => ({ label: i === ps.length - 1 ? `Wave ${String(i + 1)} · 100 %` : `Wave ${String(i + 1)} · ${String(p)} %`, percent: p })) : null;
}
/** The campaign's start as an instant: the datetime-local value read in the display time zone ("" while empty). */
export const campaignStart = (d: Pick<CampaignDraft, "startAt">, zone: string) => (d.startAt ? zonedInstant(d.startAt.slice(0, 10), d.startAt.slice(11, 16), zone) : "");
export function campaignErrors(d: CampaignDraft, now: Date, zone = "Asia/Kuala_Lumpur", t: T = en): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.modelId) e.modelId = t("Choose a model");
  if (!d.targetVersion) e.targetVersion = t("Choose a target version");
  if (d.deviceIds.length === 0) e.deviceIds = t("Choose at least one device");
  if (!parseWaves(d.waves)) e.waves = t("Ascending percentages ending at 100, e.g. 10, 50, 100");
  const ap = Number(d.autoPause);
  if (!(Number.isSafeInteger(ap) && ap >= 1 && ap <= 50)) e.autoPause = t("1–50 %");
  if (!/^\d{2}:\d{2}$/.test(d.startLocal) || !/^\d{2}:\d{2}$/.test(d.endLocal)) e.window = t("HH:MM – HH:MM");
  const at = Date.parse(campaignStart(d, zone));
  if (!d.startAt || Number.isNaN(at) || at < now.getTime() + 24 * 3600 * 1000) e.startAt = t("At least 24 hours ahead");
  return e;
}
