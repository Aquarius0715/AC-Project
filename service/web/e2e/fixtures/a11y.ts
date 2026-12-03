// Automated accessibility checks (NFR-01, deterministic contracts: zero unresolved axe critical / serious issues, IR359,
// IR360): axe-core over the page or one part of it — an open dialog — for WCAG 2.0 / 2.1 / 2.2 A and AA. axe is
// injected with page.evaluate, which the page CSP does not govern, so the policy stays as strict as in production.
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
interface AxeApi { run: (context: unknown, options: object) => Promise<{ violations: Violation[] }> }
interface Violation { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }

/** The critical and serious violations of the page, or of the elements `scope` selects, as readable lines. */
export async function axeViolations(page: Page, scope?: string): Promise<string[]> {
  if (scope) await page.locator(scope).first().waitFor({ state: "visible" });
  // a transition still running (a button fading from disabled, a dialog opening) would be measured half-way
  await page.waitForFunction(() => document.getAnimations().every((a) => a.effect?.getComputedTiming().endTime === Infinity || a.playState !== "running"));
  // what the page does after its first frames (a checkbox takes its label's name, a table that overflows becomes focusable)
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { done(); }); }); }));
  await page.evaluate(AXE);
  const found = await page.evaluate(async ([s, tags]) => {
    // axe-core put itself on the page by the evaluate above; the check says so instead of asserting it
    const loaded: unknown = Reflect.get(globalThis, "axe");
    const isAxe = (v: unknown): v is AxeApi => typeof v === "object" && v !== null && "run" in v && typeof v.run === "function";
    if (!isAxe(loaded)) throw new Error("axe-core did not load on the page");
    const axe = loaded;
    const { violations } = await axe.run(s ? { include: [s] } : document, { runOnly: { type: "tag", values: tags } });
    return violations;
  }, [scope ?? null, TAGS] as const);
  return found.filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id} (${v.impact ?? ""}) ×${String(v.nodes.length)} — ${v.help} — ${v.nodes[0]?.target.join(" ") ?? ""}`);
}

/** Fails the test on any critical or serious violation of the page or of `scope` (a dialog: `[role="dialog"]`). */
export async function expectAccessible(page: Page, scope?: string): Promise<void> {
  expect(await axeViolations(page, scope), `critical or serious accessibility violations${scope ? ` in ${scope}` : ""} at ${new URL(page.url()).pathname}`).toEqual([]);
}
