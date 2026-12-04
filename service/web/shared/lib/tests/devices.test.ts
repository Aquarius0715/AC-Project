import { describe, expect, it } from "vitest";
import {
  campaignErrors, campaignFacts, campaignRows, campaignStart, capabilityChanges, capabilityDraft, capabilityErrors, deviceRows, firmwareProblem, iotModelChanges, iotModelDraft, iotModelInput, iotModelRows, modelRows, parseWaves,
  mqttNodeValue, resultReason, shortChecksum, waveStates,
  type ApiCampaign, type ApiCapability, type ApiDevice, type ApiIoTModel, type CampaignDraft,
} from "@ac/web/lib/devices";
import { i18nOf } from "@ac/web/lib/i18n";
import { must } from "./must";

const ASIA_TOKYO = "Asia/Tokyo";

const firstRow = (...args: Parameters<typeof campaignRows>) => must(campaignRows(...args)[0]); // a campaign row the test expects

const MS = i18nOf({ locale: "ms", timeZone: ASIA_TOKYO });
const NOW = new Date("2026-09-14T01:00:00Z"); // 09:00 in Kuala Lumpur, 10:00 in Tokyo
const cap: ApiCapability = {
  id: "m1", version: 3, updatedAt: "2026-09-10T02:00:00Z", manufacturer: "DemoAir", model: "SPL-100", control: true, modeControl: true, fanControl: false, temperature: { min: 16, max: 30, step: 1 },
  modes: ["cool"], fanLevels: [], ventilation: false, ventilationLevels: [],
};
const iot: ApiIoTModel = {
  id: "m1", version: 2, updatedAt: "2026-09-10T02:00:00Z", manufacturer: "DemoNode", model: "ESP-1", sensors: [{ metric: "temperature", unit: "°C", staleAfterSeconds: 120, boundaryId: null }], firmwareCandidates: ["v1", "v2"],
};
const row = (over: Partial<ApiDevice>): ApiDevice => ({ id: "d1", version: 2, unitId: "u1", iotModelId: "m1", serial: "AC-DEMO-0001", connection: "online", lastSeenAt: null, firmwareVersion: "v1", powerSignal: "on", tamper: "clear", sensors: [], ...over });
const units = [{ id: "u1", displayName: "Bedroom AC", modelId: "m1", iotModelId: "m1", customerOrgId: "org-a", archived: false }, { id: "u2", displayName: "Old AC", modelId: "m1", iotModelId: "m1", customerOrgId: "org-a", archived: true }];
const draft = (over: Partial<CampaignDraft>): CampaignDraft => ({ modelId: "m1", targetVersion: "v2", deviceIds: ["d1"], waves: "10, 50, 100", startLocal: "02:00", endLocal: "05:00", autoPause: "5", startAt: "2026-09-16T10:00", ...over });

const r = (waveIndex: number, status: ApiCampaign["results"][number]["status"]) => ({ deviceId: `d${String(waveIndex)}${status}`, reasonKey: null, at: null, waveIndex, status });

describe("HQ device registry", () => {
  it("lists models and devices", () => {
    expect(modelRows([cap], units, [row({}), row({ id: "d2", unitId: null })])[0]).toMatchObject({ name: "DemoAir SPL-100", used: "1 unit · 1 device", inUse: true, updated: "10 Sept 2026, 10:00 am MYT" });
    expect(iotModelRows([iot], units, [row({}), row({ id: "d2", unitId: null })])[0]).toMatchObject({ name: "DemoNode ESP-1", used: "1 unit · 2 devices", inUse: true });
    // nothing on it: Delete stays on (UI/UX loop R133)
    expect([modelRows([cap], [], [])[0]?.inUse, iotModelRows([iot], [], [])[0]?.inUse]).toStrictEqual([false, false]);
    expect(deviceRows([row({}), row({ id: "d2", unitId: null, tamper: "detected" })], units).map((device) => [device.unit, device.tamper])).toStrictEqual([["Bedroom AC", false], ["Unbound", true]]);
    expect(capabilityErrors({ ...capabilityDraft(cap), control: false, changeReason: "" }, true)).toStrictEqual({ control: "Mode, fan or temperature control needs power control", changeReason: "A reason is required (1–1000 characters)" });
  });

  it("counts for a model only its own units in use and the devices on them", () => {
    const more = [...units, { id: "u3", displayName: "Hall AC", modelId: "m2", iotModelId: "m2", customerOrgId: "org-a", archived: false }, { id: "u4", displayName: "Study AC", modelId: "m1", iotModelId: "m1", customerOrgId: "org-a", archived: false }];
    const devices = [row({}), row({ id: "d2", unitId: "u3", iotModelId: "m2" }), row({ id: "d3", unitId: null, iotModelId: "m2" })];
    expect(modelRows([cap, { ...cap, id: "m2" }, { ...cap, id: "m3" }], more, devices).map((m) => [m.used, m.inUse])).toStrictEqual([["2 units · 1 device", true], ["1 unit · 1 device", true], ["0 units · 0 devices", false]]);
    expect(iotModelRows([iot, { ...iot, id: "m2" }, { ...iot, id: "m3" }], more, devices).map((m) => [m.used, m.inUse])).toStrictEqual([["2 units · 1 device", true], ["1 unit · 2 devices", true], ["0 units · 0 devices", false]]);
    expect(iotModelRows([iot], [], [row({})])[0]?.inUse).toBe(true); // a device alone holds the model
  });

  it("checks a campaign: waves, the start in the display time zone and the device window", () => {
    expect(parseWaves("10, 50, 100")?.map((w) => w.percent)).toStrictEqual([10, 50, 100]);
    expect([parseWaves("50, 10, 100"), parseWaves("10, 50"), parseWaves("0, 100")]).toStrictEqual([null, null, null]);
    expect([campaignStart(draft({}), "Asia/Kuala_Lumpur"), campaignStart(draft({}), ASIA_TOKYO), campaignStart(draft({ startAt: "" }), ASIA_TOKYO)]).toStrictEqual(["2026-09-16T02:00:00.000Z", "2026-09-16T01:00:00.000Z", ""]);
    expect(campaignErrors(draft({}), NOW, ASIA_TOKYO)).toStrictEqual({});
    expect(campaignErrors(draft({ startAt: "2026-09-15T09:30", waves: "10, 50", autoPause: "60", deviceIds: [] }), NOW, ASIA_TOKYO)).toStrictEqual({
      startAt: "At least 24 hours ahead", waves: "Ascending percentages ending at 100, e.g. 10, 50, 100", autoPause: "1–50 %", deviceIds: "Choose at least one device",
    }); // 09:30 tomorrow in Tokyo is 23.5 h ahead
    const c: ApiCampaign = { id: "k1", version: 1, modelId: "m1", fromVersions: [], targetVersion: "v2", deviceIds: ["d1"], waves: [{ label: "Wave 1 · 100 %", percent: 100 }], window: { startLocal: "02:00", endLocal: "05:00" },
      autoPauseFailurePercent: 5, startAt: "2026-09-16T02:00:00Z", state: "scheduled", progress: { succeeded: 0, installing: 0, pending: 1, failed: 0, skipped: 0 }, results: [], reason: null,
      checksum: "sha256:9f3c0e5d7a1b2c3da1", createdAt: "2026-09-14T01:00:00Z", createdByMembershipId: "m-hq" };
    expect(campaignRows([c], [iot])[0]).toMatchObject({ model: "DemoNode ESP-1", versions: "any → v2", start: "16 Sept 2026, 10:00 am MYT" });
    // the facts above the waves (Figma Admin 04-9)
    expect(campaignFacts(firstRow([c], [iot]))).toStrictEqual([
      ["Model / version", "DemoNode ESP-1 · any → v2 (signed, sha256 9f3c…a1)"], ["Window", "02:00–05:00 device local time"], ["Auto-pause", "failure rate > 5 % in a wave"],
      ["Starts", "16 Sept 2026, 10:00 am MYT"], ["Created", "14 Sept 2026, 9:00 am MYT"],
    ]);
    // the scheduling member's name where the session may read members (IR344)
    expect(campaignFacts(firstRow([c], [iot], undefined, new Map([["m-hq", "hq-operator"]]))).at(-1)).toStrictEqual(["Created", "hq-operator · 14 Sept 2026, 9:00 am MYT"]);
    expect([shortChecksum("sha256:abcd"), shortChecksum("plain0123456789")]).toStrictEqual(["sha256 abcd", "plai…89"]);
    expect(campaignFacts(firstRow([c], [iot], MS), MS).map(([k]) => k)).toStrictEqual(["Model / versi", "Tetingkap", "Jeda automatik", "Bermula", "Dicipta"]);
  });

  it("words the runner's results and each wave's state (BR-A20, IR339)", () => {
    expect([resultReason("errors.device_offline"), resultReason("errors.install_timeout"), resultReason("error.checksum_mismatch"), resultReason(null)])
      .toStrictEqual(["Skipped — offline", "Failed — no answer within 60 s; the old version is kept", "checksum mismatch", ""]);
    const waves = [{ label: "Pilot", percent: 34 }, { label: "All", percent: 100 }, { label: "Rest", percent: 100 }];
    const results = [r(0, "succeeded"), r(0, "succeeded"), r(1, "succeeded"), r(1, "failed"), r(2, "pending")];
    expect(waveStates({ waves, results, state: "running" })).toStrictEqual(["done", "running", "waiting"]);
    expect(waveStates({ waves, results, state: "paused" })).toStrictEqual(["done", "paused", "waiting"]);
    expect(waveStates({ waves, results: results.map((x) => ({ ...x, status: "pending" as const })), state: "scheduled" })).toStrictEqual(["waiting", "waiting", "waiting"]);
    expect(waveStates({ waves: waves.slice(0, 1), results: [r(0, "succeeded")], state: "completed" })).toStrictEqual(["done"]);
  });
});

describe("HQ device registry in Malay with the display time zone (IR295)", () => {
  it("words the rows, operations and campaign checks", () => {
    expect(modelRows([cap], units, [], MS)[0]).toMatchObject({ used: "1 unit · 0 peranti", updated: "10 Sep 2026, 11:00 PG GMT+9" });
    expect(deviceRows([row({ unitId: null })], units, MS.t)[0]?.unit).toBe("Tidak terikat");
    expect(campaignErrors(draft({ modelId: "" }), NOW, ASIA_TOKYO, MS.t)).toStrictEqual({ modelId: "Pilih model" });
    expect(campaignRows([{ id: "k", version: 1, modelId: "x", fromVersions: [], targetVersion: "v2", deviceIds: [], waves: [], window: { startLocal: "00:00", endLocal: "23:59" }, autoPauseFailurePercent: 10, startAt: "2026-09-16T02:00:00Z", state: "paused", checksum: "", createdAt: "2026-09-15T00:00:00Z", createdByMembershipId: null, progress: { succeeded: 0, installing: 0, pending: 0, failed: 0, skipped: 0 }, results: [], reason: null }], [], MS)[0])
      .toMatchObject({ model: "model", versions: "mana-mana → v2", start: "16 Sep 2026, 11:00 PG GMT+9" });
    expect(resultReason("errors.device_busy", MS.t)).toBe("Dilangkau — unit sedang sibuk (operasi, arahan, ujian diagnostik atau sekatan)");
  });
});

describe("the model editor's changes and firmware candidates (Figma Admin 106:3, IR350)", () => {
  it("names what a draft changes, not the reason", () => {
    const saved = capabilityDraft(cap);
    expect(capabilityChanges(saved, saved)).toStrictEqual([]);
    expect(capabilityChanges({ ...saved, changeReason: "bulletin" }, saved)).toStrictEqual([]);
    expect(capabilityChanges({ ...saved, ventilation: true, ventilationLevels: ["low"], max: "28" }, saved)).toStrictEqual(["temperature", "ventilation levels"]);
    const iotSaved = iotModelDraft(iot);
    expect(iotModelChanges({ ...iotSaved, firmware: ["v1"] }, iotSaved)).toStrictEqual(["firmware candidates"]);
    expect(capabilityChanges({ ...saved, modes: ["cool"], min: "16.0" }, saved)).toStrictEqual([]); // the same values written differently
    expect(capabilityChanges({ ...saved, model: "SPL-101" }, saved, MS.t)).toStrictEqual(["identiti"]);
  });
  it("adds a firmware version once, trimmed, and saves the list without duplicates", () => {
    expect([firmwareProblem("", ["v1"]), firmwareProblem(" v1 ", ["v1"]), firmwareProblem("x".repeat(33), []), firmwareProblem(" v3 ", ["v1"])])
      .toStrictEqual(["Enter a version", "v1 is already a candidate", "Firmware versions are at most 32 characters", null]);
    expect(iotModelInput({ ...iotModelDraft(iot), firmware: ["v1", " v2", "v1"] }).firmwareCandidates).toStrictEqual(["v1", "v2"]);
    expect(iotModelDraft(iot).firmware).toStrictEqual(["v1", "v2"]);
  });
});

const value = (raw: string) => mqttNodeValue(raw);

describe("a device's MQTT node ID (IR635)", () => {
  it("is the trimmed text as the firmware sends it; empty clears it; anything else is refused", () => {
    expect(["node_1", "  Node-2 ", "A", "n".repeat(64)].map((raw) => value(raw))).toStrictEqual(["node_1", "Node-2", "A", "n".repeat(64)]);
    expect(["", " ".repeat(3)].map((raw) => value(raw))).toStrictEqual([null, null]);
    const refused = ["node 1", "node/1", "ノード", "n".repeat(65), "a+b", "node_1\n2"].map((raw) => value(raw));
    expect(refused.filter((node) => node !== undefined)).toStrictEqual([]);
    expect(refused).toHaveLength(6);
  });
});
