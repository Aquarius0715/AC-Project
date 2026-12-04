import { describe, expect, it } from "vitest";
import { policyErrors, policyForm, summaryText, type PolicyForm } from "@ac/web/lib/customerPolicies";

// The limits of the client's own alert rules (FR-C15, DD-C15): what the editor takes at each limit and refuses beyond it.

const form = (over: Partial<PolicyForm>): PolicyForm => ({ ...policyForm(), name: "Hot room", ...over });
const refused = (over: Partial<PolicyForm>) => Object.keys(policyErrors(form(over)));

describe("the limits of an alert rule", () => {
  it("takes a name of 120 characters, as the API counts them", () => {
    expect([refused({ name: "n".repeat(120) }), refused({ name: "🌡".repeat(120) }), refused({ name: "n".repeat(121) }), refused({ name: " " })]).toStrictEqual([[], [], ["name"], ["name"]]);
  });

  it("takes a duration from 1 second to 24 hours", () => {
    expect([refused({ duration: "1", unit: "s" }), refused({ duration: "1440", unit: "min" })]).toStrictEqual([[], []]);
    expect([refused({ duration: "0" }), refused({ duration: "1441", unit: "min" }), refused({ duration: "" }), refused({ duration: "x" })]).toStrictEqual([["duration"], ["duration"], ["duration"], ["duration"]]);
  });

  it("needs both numbers, and the recovery on the other side of the threshold", () => {
    expect([refused({ threshold: "" }), refused({ recovery: " " }), refused({ recovery: "31" }), refused({ operator: "lte", recovery: "28" }), refused({ operator: "lte", recovery: "32" })])
      .toStrictEqual([["threshold"], ["recovery"], ["recovery"], ["recovery"], []]);
  });

  it("needs a day and two different times only when a window is set", () => {
    expect([refused({ windowOn: true }), refused({ windowOn: false, weekdays: [], end: "08:00" })]).toStrictEqual([[], []]);
    expect([{ weekdays: [] }, { end: "08:00" }, { start: "24:00" }, { end: "" }].map((w) => refused({ windowOn: true, ...w }))).toStrictEqual([["window"], ["window"], ["window"], ["window"]]);
  });

  it("says when it alerts and when it clears", () => {
    expect(summaryText(form({}))).toBe("Warn me when room temperature stays ≥ 30 °C for 1 min. Clears below 28 °C.");
    expect(summaryText(form({ operator: "lt", threshold: "18", recovery: "20" }))).toBe("Warn me when room temperature stays < 18 °C for 1 min. Clears above 20 °C.");
  });
});
