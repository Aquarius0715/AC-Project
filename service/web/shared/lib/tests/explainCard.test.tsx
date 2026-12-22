// @vitest-environment jsdom
// The AI explanation's card (IR1064): asked for with a press, shown as text, and its doubts beside it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { sentCall } from "./http";
import { ExplainCard } from "@ac/web/components/ExplainCard";

const request = { kind: "unit", unitId: "00000000-0000-4000-8000-000000000001" } as const;
const answer = { explanation: { summary: "The room is warm.", now: "Now text", changes: "Change text", attention: ["Look at <b>the filter</b>"], limits: ["No power meter"] }, asOf: "2026-12-17T05:00:00.000Z", unverified: ["77"] };
const show = () => render(<ExplainCard request={request} hint="Hint" />);
const press = () => { fireEvent.click(screen.getByRole("button", { name: "Explain" })); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ExplainCard", () => {
  it("asks only when pressed, and shows the answer as text with its time and the figures to check", async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json(answer)));
    vi.stubGlobal("fetch", fetch);
    show();
    expect(fetch).not.toHaveBeenCalled();
    press();
    expect(screen.getByRole("button", { name: "Explaining…" })).toHaveProperty("disabled", true);
    expect(await screen.findByText("The room is warm.")).toBeTruthy();
    const [url, init] = sentCall(fetch.mock.calls);
    expect([url, init.body]).toStrictEqual(["/bff/explain", JSON.stringify(request)]);
    expect(screen.getByText("Look at <b>the filter</b>")).toBeTruthy();
    expect(screen.getByText("No power meter")).toBeTruthy();
    expect(screen.getByText("Not in the data, check before use: 77")).toBeTruthy();
    expect(screen.getByText(/Written by AI from the data at 17 Dec 2026/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Explain again" })).toBeTruthy();
  });
  it("leads to a request for a check beside what to check, where the page gives one", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(answer))));
    render(<ExplainCard request={request} hint="Hint" help={{ href: "/customer/maintenance?new=u-1", text: "Request maintenance" }} />);
    press();
    const link = await screen.findByRole("link", { name: "Request maintenance" });
    expect(link.getAttribute("href")).toBe("/customer/maintenance?new=u-1");
  });
  it("says so when nothing needs attention, and leaves out what is empty", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ ...answer, unverified: [], explanation: { ...answer.explanation, attention: [], limits: [] } }))));
    show();
    press();
    expect(await screen.findByText("Nothing in the data needs attention.")).toBeTruthy();
    expect(screen.queryByText("What the data cannot tell")).toBeNull();
    expect(screen.queryByText(/Not in the data/)).toBeNull();
  });
  it.each([
    ["a refusal", () => Promise.resolve(Response.json({ code: "UNAVAILABLE", messageKey: "error.unavailable" }, { status: 503 }))],
    ["no connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["an answer of another shape", () => Promise.resolve(Response.json({ explanation: {} }))],
  ])("shows %s as a message and can be pressed again", async (_name, reply) => {
    vi.stubGlobal("fetch", vi.fn(reply));
    show();
    press();
    const message = await screen.findByRole("status");
    expect(message.textContent).not.toBe("");
    expect(screen.getByRole("button", { name: "Explain" })).toHaveProperty("disabled", false);
  });
  it("ends the request when the page is left", () => {
    const fetch = vi.fn(() => new Promise<Response>(() => { /* never answers */ }));
    vi.stubGlobal("fetch", fetch);
    const { unmount } = show();
    press();
    unmount();
    const [, init] = sentCall(fetch.mock.calls);
    expect(init.signal?.aborted).toBe(true);
  });
});
