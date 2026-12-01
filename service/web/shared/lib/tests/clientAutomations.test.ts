import { describe, expect, it } from "vitest";
import {
  isChosen, actionGroupOf, actionLabel, actionOptions, afterHoursDraft, apiErrors, blankDraft, commonActionOptions, consentCard, firstAction, draftErrors, draftOf, eventTest, ruleCard, runClock, runText, saveInput, scheduleTest, summaryText, weekdaysText, whenText, type ApiAutomation, type Caps,
} from "@ac/web/lib/clientAutomations";
import { i18nOf, translator } from "@ac/web/lib/i18n";

const BEDROOM_AC = "Bedroom AC";
const TEXT_2026_09_14T10_00_00Z = "2026-09-14T10:00:00Z";
const TEXT_2026_09_14T14_00_00Z = "2026-09-14T14:00:00Z";

const ms = translator("ms");
const MS = i18nOf({ locale: "ms", timeZone: "Asia/Tokyo" });
const base = { id: "a1", version: 1, createdAt: "", updatedAt: "2026-09-10T02:00:00Z", name: "Evening cool", unitIds: ["u1"], ownerMembershipId: "m", timezone: "Asia/Kuala_Lumpur", enabled: true, priority: 1, disabledReason: null, onlyIf: [], lastRun: null };
const schedule: Extract<ApiAutomation, { kind: "schedule" }> = { ...base, kind: "schedule", weekdays: [1, 2, 3, 4, 5], startLocal: "18:00", endLocal: "22:00", endsNextDay: false, startAction: { kind: "set_power", power: true }, endAction: { kind: "set_power", power: false } };
const unit = { name: BEDROOM_AC, path: "Home A › Bedroom", property: "Home A" };

describe("customer automation sentences (FR-C04, FR-C05, IR260)", () => {
  it("names days and actions in English and Malay", () => {
    expect([weekdaysText([1, 2, 3, 4, 5]), weekdaysText([6, 7]), weekdaysText([3, 1], true), weekdaysText([1, 2, 3, 4, 5, 6, 7])]).toStrictEqual(["Weekdays", "Weekends", "Mon & Wed", "Every day"]);
    expect([weekdaysText([1, 5], true, ms), actionLabel({ kind: "set_mode", mode: "dry" }, ms), actionLabel({ kind: "ventilate", level: "high" }, ms)]).toStrictEqual(["Isn & Jum", "Mod Kering", "Pengudaraan tinggi"]);
  });

  it("states when a rule runs, with its only-if conditions", () => {
    expect(whenText(schedule, "Home A")).toBe("Weekdays at 18:00 (Asia/Kuala_Lumpur)");
    const event = { ...base, kind: "event", condition: { type: "location", event: "arrival" }, action: { kind: "set_power", power: true }, onlyIf: [{ type: "occupancy", occupied: true }, { type: "weekday", weekdays: [6, 7] }] } as ApiAutomation;
    expect(whenText(event, "Home A")).toBe("Arrival at Home A · Only if: someone is home and weekends");
    expect(whenText(event, "Home A", ms)).toBe("Tiba di Home A · Hanya jika: ada orang di rumah dan hujung minggu");
  });

  it("keeps a rule's own time zone for its runs and adds the abbreviation (IR44)", () => {
    expect(runText(TEXT_2026_09_14T10_00_00Z)).toBe("Mon, 14 Sept, 18:00 MYT");
    expect(runText(TEXT_2026_09_14T10_00_00Z, "Asia/Kuala_Lumpur", MS)).toBe("Isn, 14 Sep, 18:00 MYT");
  });

  it("builds the card: status, next run, a withdrawn consent and the toggle hint", () => {
    expect(ruleCard(schedule, unit, TEXT_2026_09_14T10_00_00Z, true).steps).toStrictEqual([ // one row each: the start and the end at their times
      { key: "start", label: "Start", time: "18:00", action: "Power ON" }, { key: "end", label: "End", time: "22:00", action: "Power OFF" }]);
    expect(ruleCard({ ...schedule, endsNextDay: true }, unit, null, true).steps[1]?.time).toBe("22:00 next day");
    const superseded = { ...schedule, lastRun: { at: TEXT_2026_09_14T14_00_00Z, outcome: "skipped", reason: "superseded", commandId: null } } as ApiAutomation; // IR504
    expect([ruleCard(superseded, unit, null, true).skipped, ruleCard(superseded, unit, null, true, MS).skipped]).toStrictEqual([
      "Last evaluation skipped Mon, 14 Sept, 22:00 MYT — another schedule starts at the same time and takes over",
      "Penilaian terakhir dilangkau Isn, 14 Sep, 22:00 MYT — jadual lain bermula pada masa yang sama dan mengambil alih"]);
    expect(ruleCard(schedule, unit, TEXT_2026_09_14T10_00_00Z, true)).toMatchObject({ status: { text: "On", tone: "ok" }, action: "Power ON · at 22:00 → Power OFF (end action)", place: "Bedroom AC · Home A › Bedroom · next run Mon, 14 Sept, 18:00 MYT", note: null });
    const off = { ...base, kind: "event", enabled: false, disabledReason: "consent_revoked", unitIds: ["u1", "u2"], condition: { type: "location", event: "departure" }, action: { kind: "set_power", power: false } } as ApiAutomation;
    expect(ruleCard(off, unit, null, false)).toMatchObject({ status: { text: "Disabled · consent revoked", tone: "warn" }, note: "Will not run: location consent withdrawn 10 Sept 2026. Existing commands are not cancelled.", place: "Bedroom AC (+1 more AC) · Home A › Bedroom", toggle: { allowed: false, hint: "Grant location consent first" } });
    expect(ruleCard(off, null, null, false, MS)).toMatchObject({ status: { text: "Dilumpuhkan · persetujuan ditarik balik" }, place: "AC tidak lagi tersedia", when: "Semua orang meninggalkan premis AC (peristiwa berlepas)" });
  });

  it("words the editor in both languages: summary, checks, options, tests and the consent card (IR264)", () => {
    const d = draftOf(schedule);
    expect(summaryText(d, BEDROOM_AC, "Home A")).toBe("When Weekdays at 18:00 → Bedroom AC power ON. At 22:00 → Bedroom AC power OFF.");
    expect(summaryText({ ...d, endsNextDay: true, endLocal: "06:00", startAction: "temp:24" }, BEDROOM_AC, "Home A", ms)).toBe("Apabila Hari bekerja pada 18:00 → tetapkan Bedroom AC kepada 24°C. Pada 06:00 (hari berikutnya) → Bedroom AC kuasa MATI.");
    expect(draftErrors({ ...d, name: "", weekdays: [], startLocal: "18:00", endLocal: "18:00" }, ms)).toStrictEqual({ name: "1–120 aksara", weekdays: "Pilih sekurang-kurangnya satu hari", endLocal: "Mula dan tamat tidak boleh sama — bukan operasi 24 jam" });
    // UI/UX loop R11: the end action is "never assumed": a new schedule starts without one and cannot be saved so
    const blank = { ...blankDraft("u1", "Asia/Kuala_Lumpur"), name: "Pre-cool" };
    expect([blank.endAction, draftErrors(blank).endAction, summaryText(blank, BEDROOM_AC, "Home A")]).toStrictEqual(["", "Choose what happens at the end", "When Weekdays at 18:00 → set Bedroom AC to 25°C. At 22:00 → (not chosen yet)."]);
    // before the target AC is chosen, no action is shown: its setting fields are empty until then (IR913)
    expect(summaryText({ ...blank, unitId: "" }, "the AC", "")).toBe("When Weekdays at 18:00 → (not chosen yet). At 22:00 → (not chosen yet).");
    // a setting chosen without its value is still not chosen (IR894: Power filled in ON at the end)
    const powerOnly = { ...blank, endAction: "power:" };
    expect([isChosen("power:"), isChosen(""), isChosen("power:off"), draftErrors(powerOnly).endAction, summaryText(powerOnly, BEDROOM_AC, "Home A")]).toStrictEqual([false, false, true, "Choose what happens at the end", "When Weekdays at 18:00 → set Bedroom AC to 25°C. At 22:00 → (not chosen yet)."]);
    expect(apiErrors({ "draft.endsNextDay": "errors.over_24_hours", name: "error.length" }, ms)).toStrictEqual({ endsNextDay: "Paling lama 24 jam", name: "1–120 aksara" });
    const choices = actionOptions({ control: true, modeControl: true, fanControl: false, temperature: { min: 24, max: 25, step: 1 }, modes: ["cool"], fanLevels: [] }, ms);
    expect(choices.map((g) => [g.group, g.options.map((o) => o.label)])).toStrictEqual([["Kuasa", ["Kuasa HIDUP", "Kuasa MATI"]], ["Suhu", ["Tetapkan suhu 24°C", "Tetapkan suhu 25°C"]], ["Mod", ["Mod Sejuk"]]]);
    // the editor picks the setting, then its value: ids, the short value words, and where a switch starts
    expect(choices.map((g) => [g.id, g.options.map((o) => o.short)])).toStrictEqual([["power", ["HIDUP", "MATI"]], ["temp", ["24°C", "25°C"]], ["mode", ["Sejuk"]]]);
    expect([actionGroupOf("temp:25"), actionGroupOf("power:on"), firstAction(choices, "temp"), firstAction(choices, "power"), firstAction(choices, "mode"), firstAction(choices, "fan")])
      .toStrictEqual(["temp", "power", "temp:24", "power:on", "mode:cool", ""]);
    // the schedule test: a Monday start, its end, and the first day not selected (Saturday)
    const runs = [{ automationId: null, phase: "schedule_start" as const, at: "2026-09-18T10:00:00Z", action: { kind: "set_power" as const, power: true } }, { automationId: null, phase: "schedule_end" as const, at: "2026-09-18T14:00:00Z", action: { kind: "set_power" as const, power: false } }];
    expect(scheduleTest(runs, d, BEDROOM_AC, MS).map((r) => [r.title, r.detail])).toStrictEqual([
      ["Jum, 18 Sep, 18:00 MYT — sepadan", "Akan menghantar 1 arahan: Bedroom AC · Kuasa HIDUP"],
      ["Jum, 18 Sep, 22:00 MYT — tindakan akhir", "Akan menghantar 1 arahan: Bedroom AC · Kuasa MATI"],
      ["Sab, 19 Sep, 18:00 MYT — tidak sepadan", "Sabtu tidak dipilih — tiada apa-apa akan dihantar"],
    ]);
    expect(eventTest({ unitId: "u1", decision: "suppressed", ruleId: null, reason: "offline" }, "a1", new Map(), BEDROOM_AC, { kind: "set_power", power: true }, "2026-09-14T01:00:00Z", MS))
      .toMatchObject({ title: "Isn, 14 Sep, 09:00 MYT — tidak dihantar", detail: "Tiada apa-apa akan dihantar: AC di luar talian" });
    // a withdrawal that turned nothing off is plain; one that did warns, with the count (IR619)
    const revoked = { id: "c", version: 3, granted: false, grantedAt: null, revokedAt: "2026-09-20T01:49:00Z" };
    expect(consentCard(revoked, 0, 0)).toMatchObject({ tone: "muted", text: "Withdrawn 20 Sept 2026, 9:49 am MYT · location automations cannot run until you grant it again. Manual control and schedules are unaffected." });
    const warned = consentCard(revoked, 2, 2);
    expect(warned.tone).toBe("warn");
    expect(warned.text).toMatch(/^Withdrawn 20 Sept 2026, 9:49 am MYT · 2 location automations were turned off/);
    expect(consentCard(revoked, 0, 0, MS).text).toMatch(/^Ditarik balik .* automasi lokasi tidak boleh berjalan/);
    expect(consentCard({ id: "c", version: 2, granted: true, grantedAt: "2026-09-10T02:00:00Z", revokedAt: null }, 1, 0, MS)).toMatchObject({ title: "Diberikan", text: "Diberikan 10 Sep 2026, 11:00 PG GMT+9 · digunakan hanya oleh 1 automasi lokasi · hanya di rumah atau keluar disimpan, bukan kedudukan anda." });
    expect([runClock(TEXT_2026_09_14T14_00_00Z), runClock(TEXT_2026_09_14T14_00_00Z, "Asia/Tokyo")]).toStrictEqual(["22:00 MYT", "23:00 GMT+9"]);
  });
});

describe("ventilation in a customer rule (DD-C05 “within unit capabilities”, IR314)", () => {
  const fresh: Caps = { control: true, modeControl: false, fanControl: false, temperature: null, modes: [], fanLevels: [], ventilation: true, ventilationLevels: ["low", "high"] };
  it("offers ventilation on a model with a fresh-air function, and the AC settings only with control", () => {
    expect(actionOptions(fresh).map((g) => g.group)).toStrictEqual(["Power", "Ventilation"]);
    expect(actionOptions(fresh)[1]?.options).toStrictEqual([{ key: "vent:low", label: "Ventilate low", short: "Low" }, { key: "vent:high", label: "Ventilate high", short: "High" }]);
    expect(actionOptions({ ...fresh, control: false }).map((g) => g.group)).toStrictEqual(["Ventilation"]);
    expect(actionOptions({ ...fresh, ventilation: false }).map((g) => g.group)).toStrictEqual(["Power"]);
  });
  it("edits a ventilating rule back unchanged and says what it does", () => {
    const rule = { ...base, kind: "event", condition: { type: "occupancy", occupied: true }, action: { kind: "ventilate", level: "high" } } as ApiAutomation;
    const d = draftOf(rule);
    expect(d.action).toBe("vent:high"); // was "fan:undefined", which the API refused on save
    expect(saveInput(d)).toMatchObject({ kind: "event", action: { kind: "ventilate", level: "high" } });
    expect(summaryText(d, BEDROOM_AC, "Home A")).toBe("When someone is in the room → set Bedroom AC to ventilation high.");
    expect(summaryText(d, BEDROOM_AC, "Home A", ms)).toContain("pengudaraan tinggi");
  });
});

// A name is counted in Unicode code points, as the API counts it (1–120 after trimming): 120 emoji are a valid name even
// though they are 240 UTF-16 units (the web's string length), and 121 are not (IR-loop validator review).
describe("automation name length", () => {
  it("counts code points, as the API does", () => {
    const d = draftOf(schedule);
    expect(draftErrors({ ...d, name: "😀".repeat(120) })).not.toHaveProperty("name");
    expect(draftErrors({ ...d, name: "😀".repeat(121) })).toHaveProperty("name");
    expect(draftErrors({ ...d, name: ' '.repeat(3) })).toHaveProperty("name");
  });
});

// a time that cannot be formatted (not an instant) is shown as it came; an unknown zone falls back to Kuala Lumpur (IR687)
describe("runText / runClock with a value that does not format", () => {
  it("shows the text as it came instead of recursing without end", () => {
    expect([runText("garbage"), runClock("garbage"), runText("garbage", "Asia/Tokyo"), runClock("", "Asia/Tokyo")]).toStrictEqual(["garbage", "garbage", "garbage", ""]);
  });
  it("still falls back to Kuala Lumpur for a zone the runtime does not know", () => {
    expect([runText(TEXT_2026_09_14T10_00_00Z, "No/Such_Zone"), runClock(TEXT_2026_09_14T14_00_00Z, "No/Such_Zone")]).toStrictEqual(["Mon, 14 Sept, 18:00 MYT", "22:00 MYT"]);
  });
});

// IR802: one rule may control several ACs, so the editor offers only the actions every chosen AC takes
describe("actions of several ACs", () => {
  it("keeps the actions all chosen ACs support", () => {
    const wide: Caps = { control: true, modeControl: true, fanControl: true, temperature: { min: 16, max: 30, step: 1 }, modes: ["cool", "dry"], fanLevels: ["low", "high"] };
    const narrow: Caps = { control: true, modeControl: true, fanControl: false, temperature: { min: 24, max: 26, step: 1 }, modes: ["cool"], fanLevels: [] };
    const both = commonActionOptions([wide, narrow]);
    expect(both.map((g) => [g.id, g.options.map((o) => o.short)])).toStrictEqual([["power", ["ON", "OFF"]], ["temp", ["24°C", "25°C", "26°C"]], ["mode", ["Cool"]]]);
    expect(commonActionOptions([wide])).toStrictEqual(actionOptions(wide));
    expect([commonActionOptions([]), commonActionOptions([wide, null])]).toStrictEqual([[], []]);
  });
});

// IR811: the Running list opens a new after-hours rule with its ACs and Power OFF at 19:00; the end is left to choose
describe("after-hours preset", () => {
  it("fills the ACs and the start, never the end", () => {
    const d = afterHoursDraft(["a", "b", "c"], "Asia/Kuala_Lumpur", "Switch off after hours");
    expect([d.unitId, d.others, d.trigger, d.weekdays, d.startLocal, d.startAction, d.endAction, d.enabled, d.name])
      .toStrictEqual(["a", ["b", "c"], "schedule", [1, 2, 3, 4, 5], "19:00", "power:off", "", false, "Switch off after hours"]);
    expect(afterHoursDraft(Array.from({ length: 60 }, (_, i) => `u${String(i)}`), "UTC", "x").others).toHaveLength(49);
  });
});
