import { describe, expect, it } from "vitest";
import {
  actionLabel, actionOptions, apiErrors, blankDraft, draftErrors, ruleCard, saveInput, scheduleDraft, summaryText, weekdaysText, whenText,
  type ApiAutomation, type Caps, type Draft,
} from "@ac/web/lib/clientAutomations";

// The words and the limits of the customer's automations that the mutation tests found unchecked (IR983, IR996): each
// condition and action in words, why a rule will not run, what its switch says, and the edges of the editor's checks.

type EventRule = Extract<ApiAutomation, { kind: "event" }>;
const base = { id: "a-1", version: 2, createdAt: "", updatedAt: "2026-09-10T02:00:00Z", name: "Rule", unitIds: ["u-1"], ownerMembershipId: "m", timezone: "Asia/Kuala_Lumpur", enabled: true, priority: 3, disabledReason: null, onlyIf: null, lastRun: null };
const rule = (over: Partial<EventRule> = {}): EventRule => ({ ...base, kind: "event", condition: { type: "occupancy", occupied: true }, action: { kind: "set_power", power: true }, ...over });
const unit = { name: "Bedroom AC", path: "Home A › Bedroom", property: "Home A" };
const draft = (over: Partial<Draft> = {}): Draft => ({ ...blankDraft("u-1", "Asia/Kuala_Lumpur"), name: "Evening", endAction: "power:off", ...over });
const when = (condition: EventRule["condition"]) => whenText(rule({ condition }), "Home A");
const only = (onlyIf: ApiAutomation["onlyIf"]) => whenText(rule({ condition: { type: "pattern", localTime: "07:30" }, onlyIf }), "Home A").split("Only if: ", 2)[1];
const ran = (outcome: "command_created" | "skipped", reason: string | null) => ({ at: "2026-09-14T14:00:00Z", commandId: null, outcome, reason });
const off = (disabledReason: ApiAutomation["disabledReason"]) => ruleCard(rule({ disabledReason, enabled: false, lastRun: ran("skipped", "offline") }), unit, null, true);
const card = (unitIds: string[]) => ruleCard(rule({ unitIds }), unit, null, true);
const toggle = (over: Partial<EventRule>, isConsentGranted: boolean, of: typeof unit | null = unit) => ruleCard(rule(over), of, null, isConsentGranted).toggle;
const place = (enabled: boolean) => ruleCard(rule({ enabled }), unit, "2026-09-14T10:00:00Z", true).place;
const summary = (value: string) => summaryText(draft({ trigger: "presence", action: "power:off", extras: [{ type: "weather", operator: "gte", value }] }), "Bedroom AC", "Home A");

describe("a rule in words", () => {
  it("names the days of a list and of a sentence", () => {
    expect([weekdaysText([2]), weekdaysText([2], true), weekdaysText([5, 1, 3]), weekdaysText([5, 1, 3], true)]).toStrictEqual(["Tue", "Tue", "Mon, Wed, Fri", "Mon, Wed & Fri"]);
  });

  it("names every action", () => {
    expect([actionLabel({ kind: "set_temperature", celsius: 23.5 }), actionLabel({ kind: "set_fan", fanLevel: "mid" }), actionLabel({ kind: "ventilate", level: "low" })])
      .toStrictEqual(["Set temperature 23.5°C", "Fan Mid", "Ventilate low"]);
  });

  it("says each condition", () => {
    expect([
      when({ type: "occupancy", occupied: true }), when({ type: "occupancy", occupied: false }), when({ type: "pattern", localTime: "07:30" }),
      when({ type: "weather", metric: "temperature", operator: "gte", value: 33 }), when({ type: "weather", metric: "temperature", operator: "lt", value: 20 }),
    ]).toStrictEqual([
      "Someone is in the room (demo occupancy)", "No one detected (demo occupancy)", "Your usual time 07:30 (demo routine)",
      "Outdoor temperature ≥ 33°C (demo weather)", "Outdoor temperature < 20°C (demo weather)",
    ]);
  });

  it("adds the “Only if” conditions, with the named groups of days in lower case", () => {
    expect([
      only([{ type: "weekday", weekdays: [5, 4, 3, 2, 1] }]), only([{ type: "weekday", weekdays: [1, 2, 3, 4, 5, 6, 7] }]), only([{ type: "weekday", weekdays: [3, 1] }]),
      only([{ type: "occupancy", occupied: false }, { type: "weather", metric: "temperature", operator: "lte", value: 30 }]), only([]),
    ]).toStrictEqual(["weekdays", "every day", "Mon, Wed", "no one is home and outdoor ≤ 30°C", undefined]);
  });
});

describe("the card of a rule", () => {
  it("says why a rule was switched off, and only that", () => {
    expect(off("capability_changed")).toMatchObject({ status: { text: "Disabled · capability changed", tone: "warn" }, note: "Will not run: the AC's capabilities changed — edit the actions, then switch it on again.", skipped: null });
    expect(off("unit_archived")).toMatchObject({ status: { text: "Disabled · unit archived", tone: "warn" }, note: "Will not run: the AC was archived.", skipped: null });
    expect(off(null)).toMatchObject({ status: { text: "Off", tone: "muted" }, note: null, skipped: "Last evaluation skipped Mon, 14 Sept, 22:00 MYT — the AC is offline" });
  });

  it("shows a skip without a reason, and none for a run that sent its command", () => {
    expect([ran("skipped", null), ran("command_created", null)].map((lastRun) => ruleCard(rule({ lastRun }), unit, null, true).skipped)).toStrictEqual(["Last evaluation skipped Mon, 14 Sept, 22:00 MYT — no reason recorded", null]);
  });

  it("has one “Then” row for an event, and counts the other ACs", () => {
    expect(card(["u-1"]).steps).toStrictEqual([{ key: "action", label: "Then", time: null, action: "Power ON" }]);
    expect([card(["u-1"]).place, card(["u-1", "u-2"]).place, card(["u-1", "u-2", "u-3"]).place]).toStrictEqual([
      "Bedroom AC · Home A › Bedroom", "Bedroom AC (+1 more AC) · Home A › Bedroom", "Bedroom AC (+2 more ACs) · Home A › Bedroom"]);
  });

  it("lets a location rule be switched off without the consent, but not on; and nothing without its AC", () => {
    const location = { type: "location", event: "arrival" } as const;
    expect(toggle({ condition: location, enabled: false }, false)).toStrictEqual({ allowed: false, hint: "Grant location consent first" });
    expect(toggle({ condition: location, enabled: true }, false)).toStrictEqual({ allowed: true, hint: null });
    expect(toggle({ condition: location, enabled: false }, true)).toStrictEqual({ allowed: true, hint: null });
    expect(toggle({ enabled: false }, false)).toStrictEqual({ allowed: true, hint: null }); // no other rule needs it
    expect(toggle({}, true, null)).toStrictEqual({ allowed: false, hint: "The AC is no longer available" });
  });

  it("shows the next run of a rule that is on only", () => {
    expect([place(true), place(false)]).toStrictEqual(["Bedroom AC · Home A › Bedroom · next run Mon, 14 Sept, 18:00 MYT", "Bedroom AC · Home A › Bedroom"]);
  });
});

describe("the editor's edges", () => {
  it("saves and previews a schedule with its days in order", () => {
    const d = draft({ weekdays: [5, 1, 3], startAction: "temp:24" });
    const schedule = { weekdays: [1, 3, 5], startLocal: "18:00", endLocal: "22:00", endsNextDay: false, startAction: { kind: "set_temperature", celsius: 24 }, endAction: { kind: "set_power", power: false } };
    expect(saveInput(d)).toMatchObject({ kind: "schedule", ...schedule });
    expect(scheduleDraft(d)).toStrictEqual({ timezone: "Asia/Kuala_Lumpur", ...schedule });
  });

  it("takes a name of 1 to 120 characters", () => {
    expect([1, 120, 121].map((n) => draftErrors(draft({ name: "x".repeat(n) })).name)).toStrictEqual([undefined, undefined, "1–120 characters"]);
  });

  it("takes outdoor temperatures from −50 to 100 °C, in the trigger and in “Only if”", () => {
    const refused = "−50 to 100 °C";
    const values = ["-50", "100", "-50.5", "100.5", " ", "warm"];
    expect(values.map((value) => draftErrors(draft({ trigger: "weather", value })).value)).toStrictEqual([undefined, undefined, refused, refused, refused, refused]);
    expect(values.map((value) => draftErrors(draft({ extras: [{ type: "weather", operator: "gte", value }] })).extra0)).toStrictEqual([undefined, undefined, refused, refused, refused, refused]);
  });

  it("checks only the fields of the chosen trigger", () => {
    const elsewhere = { weekdays: [], startLocal: "", localTime: "", value: "" };
    expect(draftErrors(draft({ ...elsewhere, trigger: "presence", endAction: "" }))).toStrictEqual({});
    expect(draftErrors(draft({ trigger: "routine", localTime: "24:00" }))).toStrictEqual({ localTime: "Choose a time" });
  });

  it("compares the minutes of the start and the end, not only their hours", () => {
    expect(draftErrors(draft({ startLocal: "18:30", endLocal: "18:45" }))).toStrictEqual({});
    expect(draftErrors(draft({ startLocal: "18:45", endLocal: "18:30" }))).toStrictEqual({ endsNextDay: "The end is before the start — tick “Ends next day” for an overnight schedule" });
    expect(draftErrors(draft({ startLocal: "18:00", endLocal: "bad" }))).toStrictEqual({ endLocal: "Choose a time" });
  });

  it("shows a refusal it has no words for as plain words", () => {
    expect(apiErrors({ priority: "error.too_many_rules", name: "errors.name_taken" })).toStrictEqual({ priority: "too many rules", name: "name taken" });
  });

  it("offers only the settings the AC can change", () => {
    const caps: Caps = { control: true, modeControl: true, fanControl: true, temperature: { min: 24, max: 25, step: 0.5 }, modes: ["cool"], fanLevels: ["low", "high"] };
    const tenths = actionOptions({ ...caps, temperature: { min: 16, max: 17, step: 0.1 } }).find((g) => g.id === "temp");
    expect(tenths?.options.map((o) => o.short)).toStrictEqual(["16°C", "16.1°C", "16.2°C", "16.3°C", "16.4°C", "16.5°C", "16.6°C", "16.7°C", "16.8°C", "16.9°C", "17°C"]);
    const offered = (over: Partial<Caps>) => actionOptions({ ...caps, ...over }).map((g) => g.id);
    expect(actionOptions(caps).map((g) => [g.group, g.options.map((o) => `${o.key} ${o.label} ${o.short}`)])).toStrictEqual([
      ["Power", ["power:on Power ON ON", "power:off Power OFF OFF"]],
      ["Temperature", ["temp:24 Set temperature 24°C 24°C", "temp:24.5 Set temperature 24.5°C 24.5°C", "temp:25 Set temperature 25°C 25°C"]],
      ["Mode", ["mode:cool Mode Cool Cool"]], ["Fan", ["fan:low Fan Low Low", "fan:high Fan High High"]],
    ]);
    expect([offered({ modeControl: false }), offered({ modes: [] }), offered({ fanControl: false }), offered({ fanLevels: [] }), offered({ temperature: null })])
      .toStrictEqual([["power", "temp", "fan"], ["power", "temp", "fan"], ["power", "temp", "mode"], ["power", "temp", "mode"], ["power", "mode", "fan"]]);
  });

  it("leaves an “Only if” temperature that is not typed yet out of the summary", () => {
    expect(summary("30")).toContain(" Only if outdoor ≥ 30°C.");
    expect(summary(" ")).not.toContain("Only if");
  });
});
