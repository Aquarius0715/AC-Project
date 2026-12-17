// The call of the language model (IR1064): its settings, its answer checked, and every failure told apart from an explanation.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canExplain, explain } from "@ac/web/lib/explain";
import { explainRequestSchema } from "@ac/web/lib/explanation";
import { bodyText, sentCall } from "./http";

vi.mock("server-only", () => ({}));
const URL_V1 = "http://llm.example:8000/v1";
const explanation = { summary: "All is well.", now: "On.", changes: "None.", attention: [], limits: ["No power meter."] };
const reply = (content: string | null, finish = "stop") => Response.json({ choices: [{ finish_reason: finish, message: { content } }] });
const never = () => new AbortController().signal;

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
    expect(await explain("Units: 5", "ja", never())).toStrictEqual({ ok: true, explanation });
    const [url, init] = sentCall(fetch.mock.calls);
    expect(url).toBe(`${URL_V1}/chat/completions`);
    expect(JSON.parse(bodyText(init))).toMatchObject({ model: "model-a", messages: [{ role: "system" }, { role: "user" }], response_format: { type: "json_schema" }, chat_template_kwargs: { enable_thinking: true } });
    expect(bodyText(init)).toMatch(/"content":"Units: 5\\n[^"]*日本語/);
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
    expect(console.warn).toHaveBeenCalledOnce();
  });
  it.each([
    ["a Korean word", "ja", "時間帯ごとに 보면、夜は低い"], ["a Chinese word", "id", "Suhu 正常 saja"], ["a piece said again and again", "ja", `室温が${"こと".repeat(40)}`],
  ] as const)("asks once more after %s, and gives up after the second", async (_name, locale, now) => {
    const bad = () => reply(JSON.stringify({ ...explanation, now }));
    const fetch = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(bad()).mockResolvedValueOnce(reply(JSON.stringify(explanation)));
    vi.stubGlobal("fetch", fetch);
    expect(await explain("data", locale, never())).toStrictEqual({ ok: true, explanation });
    fetch.mockClear().mockImplementation(() => Promise.resolve(bad()));
    expect(await explain("data", locale, never())).toStrictEqual({ ok: false, reason: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("takes units of measure, and a name of the data in any script", async () => {
    const answer = { ...explanation, now: "거실 AC: 15 µg/m³, 27 °C, CO₂ 600 ppm" };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(reply(JSON.stringify(answer)))));
    expect(await explain('Air conditioner "거실 AC"', "en", never())).toStrictEqual({ ok: true, explanation: answer });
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
  it("ends with the browser's request, without a warning in the log", async () => {
    const left = new AbortController();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_done, fail) => { init.signal?.addEventListener("abort", () => { fail(new Error("aborted")); }); })));
    const asked = explain("data", "en", left.signal);
    left.abort();
    expect(await asked).toStrictEqual({ ok: false, reason: "unavailable" });
    expect(console.warn).not.toHaveBeenCalled();
  });
});

it("takes only a unit's ID or the Overview's period and scope, and no text of the browser", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  expect(explainRequestSchema.safeParse({ kind: "unit", unitId: id }).success).toBe(true);
  for (const bad of [{ kind: "unit", unitId: "x" }, { kind: "unit", unitId: id, prompt: "hi" }, { kind: "overview", from: "today", to: "now", customerId: null, propertyId: null }, {}]) expect(explainRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
});
