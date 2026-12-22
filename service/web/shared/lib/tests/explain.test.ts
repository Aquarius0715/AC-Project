// The call of the language model (IR1064): its settings, its answer checked, and every failure told apart from an explanation.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canExplain, explain as explainFor, type Audience } from "@ac/web/lib/explain";
import { customerExplainSchema, hqExplainSchema } from "@ac/web/lib/explanation";
import { bodyText, sentCall } from "./http";

vi.mock("server-only", () => ({}));
const URL_V1 = "http://llm.example:8000/v1";
const explanation = { summary: "All is well.", now: "On.", changes: "None.", attention: [], limits: ["No power meter."] };
const reply = (content: string | null, finish = "stop") => Response.json({ choices: [{ finish_reason: finish, message: { content } }] });
const never = () => new AbortController().signal;
/** Each question is another member's, unless `who` says whose. */
const explain = (data: string, locale: "en" | "ja" | "id", signal: AbortSignal, x: { who?: string; audience?: Audience } = {}) => explainFor({ data, locale, audience: x.audience ?? "hq" }, x.who ?? crypto.randomUUID(), signal);

beforeEach(() => {
  vi.stubEnv("LLM_BASE_URL", URL_V1);
  vi.stubEnv("LLM_MODEL", "model-a");
  vi.spyOn(console, "warn").mockReturnValue();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the settings", () => {
  it("needs both the address and the model, and a plain http(s) address", () => {
    expect(canExplain({ LLM_BASE_URL: URL_V1, LLM_MODEL: "m" })).toBe(true);
    for (const env of [{}, { LLM_BASE_URL: URL_V1 }, { LLM_MODEL: "m" }, { LLM_BASE_URL: " ", LLM_MODEL: "m" }, { LLM_BASE_URL: "http://user:pw@llm.example/v1", LLM_MODEL: "m" }, { LLM_BASE_URL: "file:///etc/passwd", LLM_MODEL: "m" }]) expect(canExplain(env), JSON.stringify(env)).toBe(false);
  });
  it("is off without a model and sends nothing", async () => {
    vi.stubEnv("LLM_MODEL", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await explain("data", "en", never())).toStrictEqual({ ok: false, reason: "off" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the call", () => {
  it("sends the data with the language last and returns the checked answer", async () => {
    const fetch = vi.fn(() => Promise.resolve(reply(JSON.stringify(explanation))));
    vi.stubGlobal("fetch", fetch);
    expect(await explain("Units: 5", "id", never())).toStrictEqual({ ok: true, explanation });
    const [url, init] = sentCall(fetch.mock.calls);
    expect(url).toBe(`${URL_V1}/chat/completions`);
    expect(JSON.parse(bodyText(init))).toMatchObject({ model: "model-a", messages: [{ role: "system" }, { role: "user" }], response_format: { type: "json_schema" }, chat_template_kwargs: { enable_thinking: true } });
    expect(bodyText(init)).toMatch(/"content":"Units: 5\\n[^"]*Bahasa Indonesia/);
  });
  it.each([
    ["an error status", () => Promise.resolve(new Response("", { status: 500 }))],
    ["no answer", () => Promise.reject(new TypeError("fetch failed"))],
    ["an answer cut off", () => Promise.resolve(reply(JSON.stringify(explanation), "length"))],
    ["an answer that is not JSON", () => Promise.resolve(reply("All is well."))],
    ["an answer with a field cut off", () => Promise.resolve(reply(JSON.stringify({ ...explanation, now: Array.from({ length: 1500 }, (_, i) => String(i)).join(" ").slice(0, 1500) })))],
    ["an answer stuck on one piece", () => Promise.resolve(reply(JSON.stringify({ ...explanation, changes: `室温が${"こと".repeat(40)}` })))],
    ["an empty answer", () => Promise.resolve(reply(null))],
    ["an answer of another shape", () => Promise.resolve(reply(JSON.stringify({ summary: "x" })))],
    ["a body of another shape", () => Promise.resolve(Response.json({}))],
  ])("is unavailable after %s", async (_name, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    expect(await explain("data", "en", never())).toStrictEqual({ ok: false, reason: "unavailable" });
    expect(console.warn).toHaveBeenLastCalledWith("explain failed:", expect.any(String));
  });
  it.each([
    ["a Korean word", "ja", "時間帯ごとに 보면、夜は低い。"], ["a Chinese character", "ja", "設定的变化はありません。"], ["a sentence given up", "ja", "大きく増えていて、"], ["a Chinese word", "id", "Suhu 正常 saja."],  ["a piece said again and again", "ja", `室温が${"こと".repeat(40)}。`],
  ] as const)("asks once more after %s, and gives up after the second", async (_name, locale, now) => {
    const good = { ...explanation, summary: "OK.", changes: "", limits: [] };
    const bad = () => reply(JSON.stringify({ ...good, now }));
    const fetch = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(bad()).mockResolvedValueOnce(reply(JSON.stringify(good)));
    vi.stubGlobal("fetch", fetch);
    expect(await explain("device online", locale, never())).toStrictEqual({ ok: true, explanation: good });
    fetch.mockClear().mockImplementation(() => Promise.resolve(bad()));
    expect(await explain("data", locale, never())).toStrictEqual({ ok: false, reason: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each([["an English word", "possibly 負担が増えた。"], ["a word of the data that is no name", "deviceはオンラインです。"]])("asks once more after %s, and shows the second answer even so", async (_, now) => {
    const good = { ...explanation, summary: "安定しています。", changes: "", limits: [], now: "" }, flawed = { ...good, now };
    const fetch = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(reply(JSON.stringify(flawed))).mockResolvedValueOnce(reply(JSON.stringify(good)))
      .mockResolvedValueOnce(reply(JSON.stringify(flawed))).mockResolvedValueOnce(reply(JSON.stringify(flawed)));
    vi.stubGlobal("fetch", fetch);
    expect(await explain("device online", "ja", never())).toStrictEqual({ ok: true, explanation: good });
    expect(await explain("device online", "ja", never())).toStrictEqual({ ok: true, explanation: flawed });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("takes every character of Japanese writing", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(reply(JSON.stringify({ ...explanation, summary: "漾、髙、﨑の部屋は安定しています。", now: "", changes: "", limits: [] }))));
    expect(await explain("data", "ja", never())).toMatchObject({ ok: true });
  });
  it("asks once more when the reasoning ran on or a list holds an empty line", async () => {
    const fetch = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(reply(JSON.stringify(explanation), "length")).mockResolvedValueOnce(reply(JSON.stringify(explanation)))
      .mockResolvedValueOnce(reply(JSON.stringify({ ...explanation, attention: ["Check it.", ""] }))).mockResolvedValueOnce(reply(JSON.stringify(explanation)));
    vi.stubGlobal("fetch", fetch);
    expect(await explain("data", "en", never())).toStrictEqual({ ok: true, explanation });
    expect(await explain("data", "en", never())).toStrictEqual({ ok: true, explanation });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("takes units of measure, and a name of the data in any script", async () => {
    const answer = { ...explanation, now: "거실 AC: 15 µg/m³, 27 °C, CO₂ 600 ppm." };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(reply(JSON.stringify(answer)))));
    expect(await explain('Air conditioner "거실 AC"', "en", never())).toStrictEqual({ ok: true, explanation: answer });
  });
  it("takes the words of the data and the units of measure in Japanese", async () => {
    const answer = { ...explanation, summary: "「Lobby AC」はオンラインです。", now: "IoTの装置、0.9 kW、15 µg/m³。", changes: "なし。", limits: [] };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(reply(JSON.stringify(answer)))));
    expect(await explain('"LOBBY AC"', "ja", never())).toStrictEqual({ ok: true, explanation: answer });
  });
  it("runs two at a time and says busy to a third; a finished one makes room", async () => {
    const waiting: ((r: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => { waiting.push(done); })));
    const two = [explain("a", "en", never()), explain("b", "en", never())];
    expect(await explain("c", "en", never())).toStrictEqual({ ok: false, reason: "busy" });
    for (const done of waiting) done(reply(JSON.stringify(explanation)));
    expect(await Promise.all(two)).toStrictEqual([{ ok: true, explanation }, { ok: true, explanation }]);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(reply(JSON.stringify(explanation)))));
    expect(await explain("d", "en", never())).toStrictEqual({ ok: true, explanation });
  });
  it("gives a member one answer at a time, so that the second place stays free for another", async () => {
    const waiting: ((r: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => { waiting.push(done); })));
    const first = explain("a", "en", never(), { who: "m-1" });
    expect(await explain("b", "en", never(), { who: "m-1" })).toStrictEqual({ ok: false, reason: "busy" });
    const other = explain("c", "en", never(), { who: "m-2" });
    for (const done of waiting) done(reply(JSON.stringify(explanation)));
    expect(await Promise.all([first, other])).toStrictEqual([{ ok: true, explanation }, { ok: true, explanation }]);
  });
  it("has rules of its own for a customer", async () => {
    const fetch = vi.fn(() => Promise.resolve(reply(JSON.stringify(explanation))));
    vi.stubGlobal("fetch", fetch);
    await explain("data", "en", never(), { audience: "customer" });
    await explain("data", "en", never());
    const [customer, hq] = [0, 1].map((n) => { const [, init] = sentCall(fetch.mock.calls, n); return bodyText(init); });
    for (const rule of ["Never say that an air conditioner is broken", "nothing about payments"]) {
      expect(customer).toContain(rule);
      expect(hq).not.toContain(rule);
    }
  });
  it("ends with the browser's request, without a warning in the log", async () => {
    const left = new AbortController();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_done, fail) => { init.signal?.addEventListener("abort", () => { fail(new Error("aborted")); }); })));
    const asked = explain("data", "en", left.signal);
    left.abort();
    expect(await asked).toStrictEqual({ ok: false, reason: "unavailable" });
    expect(console.warn).not.toHaveBeenCalled();
  });
});

describe("what the browser may name", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("is a unit, HQ's period and scope or the customer's home page, and never a text", () => {
    for (const schema of [hqExplainSchema, customerExplainSchema]) {
      expect(schema.safeParse({ kind: "unit", unitId: id }).success).toBe(true);
      for (const bad of [{ kind: "unit", unitId: "x" }, { kind: "unit", unitId: id, prompt: "hi" }, { kind: "overview", from: "today", to: "now", customerId: null, propertyId: null }, {}]) expect(schema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("keeps each app to its own page", () => {
    const home = { kind: "home", period: "7d", propertyId: id, unitId: null };
    const overview = { kind: "overview", from: "2026-12-16T16:00:00Z", to: "2026-12-17T01:00:00Z", customerId: null, propertyId: null };
    expect([customerExplainSchema.safeParse(home).success, hqExplainSchema.safeParse(home).success]).toStrictEqual([true, false]);
    expect([customerExplainSchema.safeParse(overview).success, hqExplainSchema.safeParse(overview).success]).toStrictEqual([false, true]);
    expect(customerExplainSchema.safeParse({ ...home, period: "1y" }).success).toBe(false);
  });
});
