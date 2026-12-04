// Every display language fits the screens (IR987): each screen that needs no record is opened in each language, on a desktop
// and on a phone. No page scrolls sideways, no text is cut off without an ellipsis, and no two controls lie on each other.
// The phone width in Malay is the crawl of smoke.e2e.ts, which also checks accessibility and the size of touch targets.
import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { displayZone, ENGLISH, INDONESIAN, JAPANESE, MALAY, setDisplay } from "../../fixtures/display";
import { routes } from "../../fixtures/screens";

const SIZES = [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }, { width: 360, height: 800 }];

let zoneBefore: string | null = null;

test.afterEach(async ({ page }) => {
  if (zoneBefore) await setDisplay(page, ENGLISH, zoneBefore);
  zoneBefore = null;
});

interface Line { left: number; right: number; top: number; bottom: number }
/** A text or control: a link in a paragraph can have two lines. */
interface Box { name: string; cut: boolean; control: boolean; lines: Line[]; parents: number[] }

const overlap = (a: Line, b: Line) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;

/** The texts and controls the page shows, with their places, and how far it scrolls sideways. */
const boxes = (page: Page): Promise<{ wide: number; boxes: Box[] }> => page.evaluate(() => {
  const all = [...document.querySelectorAll("button, a, h1, h2, h3, label, th, select, [role=tab], [data-slot=badge]")]
    .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[aria-hidden="true"], .sr-only'));
  return {
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    boxes: all.map((e) => {
      const style = getComputedStyle(e);
      return {
        lines: [...e.getClientRects()].map(({ left, right, top, bottom }) => { return { left, right, top, bottom }; }), name: `"${e.textContent.trim().slice(0, 50)}"`,
        cut: e.tagName !== "SELECT" && e.textContent.trim() !== "" && e.clientWidth > 0 && e.scrollWidth - e.clientWidth > 2 && ["hidden", "clip"].includes(style.overflowX) && style.textOverflow !== "ellipsis",
        control: e.matches("main :is(button, a, select, [role=tab])") && !e.closest('[class*="sticky"], [class*="fixed"]'),
        parents: all.entries().filter(([, p]) => p !== e && p.contains(e)).map(([i]) => i).toArray(),
      };
    }),
  };
});

/** What does not fit on the page. */
async function misfits(page: Page): Promise<string[]> {
  const seen = await boxes(page);
  const found = seen.boxes.filter((b) => b.cut).map((b) => `${b.name} is cut off`);
  if (seen.wide > 1) found.push(`scrolls sideways by ${String(seen.wide)} px`);
  for (const [i, a] of seen.boxes.entries()) {
    const on = seen.boxes.filter((b, k) => k > i && a.control && b.control && !b.parents.includes(i) && !a.parents.includes(k)
      && a.lines.some((x) => b.lines.some((y) => overlap(x, y))));
    found.push(...on.map((b) => `${a.name} lies on ${b.name}`));
  }
  return found;
}

for (const [name, language] of [["Japanese", JAPANESE], ["Indonesian", INDONESIAN], ["Malay", MALAY]] as const) {
  test(`every screen fits in ${name}`, async ({ page, app }) => {
    test.setTimeout(480_000);
    const zone = await displayZone(page);
    zoneBefore = zone;
    await setDisplay(page, language, zone);
    const screens = routes(app.id).map((r) => r.path).filter((p) => !p.includes("[") && (p.startsWith(app.home) || p.startsWith("/settings") || p.startsWith("/notifications")));
    const wrong: string[] = [];
    for (const screen of screens) {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto(screen);
      await expect(page.locator('[role="status"][aria-busy="true"]:visible')).toHaveCount(0, { timeout: 30_000 });
      for (const size of SIZES) {
        await page.setViewportSize(size);
        // a chart follows the new width a moment later: what is still wrong after that counts
        await expect.poll(() => misfits(page), { timeout: 3000 }).toEqual([]).catch(() => null);
        const bad = await misfits(page);
        wrong.push(...bad.map((b) => `${screen} at ${String(size.width)} px: ${b}`));
      }
    }
    expect(wrong).toEqual([]);
  });
}
