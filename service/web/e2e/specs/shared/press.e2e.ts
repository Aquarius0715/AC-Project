// Every button, tab and disclosure an app's pages show answers a press (IR958): the page stays (no error boundary, no
// page error), and a dialog it opens has no critical or serious axe violation and closes with Escape. Nothing is
// saved: the run answers no Server Action and no write of the relay, so a button that saves at once shows what the app says when
// the server cannot be reached (IR717). One page per screen and tab, each control once by its name.
import type { Page } from "@playwright/test";
import { test, expect, FAILED_PAGE, CANCELLED_LOAD } from "../../fixtures/test";
import { axeViolations } from "../../fixtures/a11y";
import type { App } from "../../fixtures/apps";
import { routes } from "../../fixtures/screens";
import { must } from "../../fixtures/must";

const CONTROLS = 'main button:visible:enabled, main [role="tab"]:visible, main summary:visible';
const DIALOG = '[role="dialog"]:visible, [role="alertdialog"]:visible';
const PER_PAGE = 40;

/** The screens the app links to, one URL per route and tab. */
async function screensOf(page: Page, app: App): Promise<string[]> {
  const all = routes(app.id);
  const found = new Map<string, string>();
  const queue = [app.home, "/notifications", "/settings/preferences"];
  const read = new Set<string>();
  while (queue.length > 0) {
    const path = must(queue.shift());
    const url = new URL(path, app.url);
    const route = all.find((r) => r.pattern.test(url.pathname));
    const key = `${route?.path ?? url.pathname}?${url.searchParams.get("tab") ?? ""}`;
    if (!route || found.has(key) || read.has(path)) continue;
    read.add(path);
    await page.goto(path);
    found.set(key, path);
    const links = await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    queue.push(...links.filter((href) => href.startsWith(app.home)));
  }
  return found.values().toArray();
}

/** The controls of the page in their order, as their names without numbers: a row's "Open INV-0012" is one control. */
const namesOn = (page: Page) => page.locator(CONTROLS).evaluateAll((els) => els.map((el) => {
  const name = (el.getAttribute("aria-label") ?? el.textContent).replaceAll(/\s+/g, " ").trim();
  return `${el.getAttribute("role") ?? el.tagName.toLowerCase()} ${name.replaceAll(/\d+/g, "#").slice(0, 60)}`;
}));

/** Opens a page. WebKit stops the opening when the link pressed before it is only now followed: it is then opened again. */
async function open(page: Page, url: string) {
  await page.goto(url).catch(async (error: unknown) => {
    if (!String(error).includes("interrupted by another navigation")) throw error;
    await page.goto(url);
  });
}

/** Presses each control of one page once and returns what went wrong. */
async function pressAll(page: Page, path: string): Promise<string[]> {
  const wrong: string[] = [];
  const pressed = new Set<string>();
  await open(page, path);
  const start = page.url();
  while (pressed.size < PER_PAGE) {
    const names = await namesOn(page);
    const name = names.find((n) => !pressed.has(n));
    if (name === undefined) break;
    pressed.add(name);
    const say = (what: string) => { wrong.push(`${path}: ${name}: ${what}`); };
    await page.locator(CONTROLS).nth(names.indexOf(name)).click({ timeout: 3000 }).catch(async (error: unknown) => {
      // the list may have been drawn anew meanwhile: the control is pressed at its new place, if it still has one
      const now = await namesOn(page);
      const at = now.indexOf(name);
      if (at === -1) return;
      await page.locator(CONTROLS).nth(at).click({ timeout: 3000 }).catch(() => {
        say(String(error).split("\n").find((l) => l.includes("intercepts"))?.trim() ?? "cannot be pressed");
      });
    });
    await page.evaluate(() => new Promise<void>((done) => { setTimeout(done, 150); })).catch(() => { /* the press opened another page */ });
    if (FAILED_PAGE.test(await page.locator("body").innerText())) say("the page failed");
    if (await page.locator(DIALOG).count() > 0) {
      // a dialog that closes by itself meanwhile has nothing left to check
      const violations = await axeViolations(page, '[role="dialog"], [role="alertdialog"]').catch((error: unknown) => {
        if (String(error).includes("No elements found for include")) return [];
        throw error;
      });
      for (const v of violations) say(v);
      await page.keyboard.press("Escape");
      await expect(page.locator(DIALOG)).toHaveCount(0, { timeout: 3000 }).catch(async () => {
        say("Escape does not close the dialog");
        await open(page, start);
      });
    }
    if (new URL(page.url()).pathname === new URL(start).pathname) await page.keyboard.press("Escape"); // a menu or a list it opened
    else await open(page, start);
  }
  return wrong;
}

test("every button, tab and disclosure answers a press", async ({ page, app }) => {
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!CANCELLED_LOAD.test(e.message)) errors.push(`${page.url()}: ${e.message}`); });
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    const isWrite = route.request().method() !== "GET" && (headers["next-action"] !== undefined || headers["idempotency-key"] !== undefined);
    await (isWrite || route.request().url().includes("/bff/auth/logout") ? route.abort() : route.fallback());
  });
  const wrong: string[] = [];
  const screens = await screensOf(page, app);
  for (const path of screens) wrong.push(...(await pressAll(page, path)));
  expect.soft(wrong, "controls that did not answer a press").toEqual([]);
  expect(errors, "page errors").toEqual([]);
  expect(screens.length).toBeGreaterThan(3);
});
