// Every button, tab and disclosure an app's pages show answers a press (IR958): the page stays (no error boundary, no
// page error), and a dialog it opens has no critical or serious axe violation and closes with Escape. The fields of
// the page and of its dialogs are then filled in, the dialogs' buttons pressed and the page's links followed, but not in
// a pull request's run (IR973, IR974). Nothing is saved: the run answers no Server Action and no write of the relay, so a button
// that saves at once shows what the app says when the server cannot be reached (IR717). One page per screen, tab and kind
// of query (a list with a record open, IR978), each control of a screen once by its name.
import type { Locator, Page, Request } from "@playwright/test";
import { test, expect, FAILED_PAGE, CANCELLED_LOAD } from "../../fixtures/test";
import { signIn } from "../../fixtures/auth";
import { axeViolations } from "../../fixtures/a11y";
import type { App } from "../../fixtures/apps";
import { routes } from "../../fixtures/screens";
import { must } from "../../fixtures/must";

const CONTROLS = 'main button:visible:enabled, main [role="tab"]:visible, main summary:visible';
const LINKS = 'main a[href^="/"]:visible:not([target], [download])';
const LOADING = '[role="status"][aria-busy="true"]:visible';
const DIALOG = '[role="dialog"]:visible, [role="alertdialog"]:visible';
const FIELDS = ["input:not([type=hidden], [type=file], [readonly])", "select", "textarea", 'button[role="checkbox"]', 'button[role="switch"]', 'button[role="radio"]']
  .map((field) => `${field}:visible:enabled:not([aria-hidden="true"])`).join(", ");
/** What a field of each type is given; one of no type here is text. */
const VALUES = new Map([["date", "2026-12-10"], ["time", "10:00"], ["datetime-local", "2026-12-10T10:00"], ["month", "2026-12"], ["number", "1"], ["email", "test@example.com"], ["tel", "+60123456789"]]);
const TOGGLES = new Set(["checkbox", "radio", "switch"]);
/** A dialog's buttons that only leave it: they are pressed last. */
const LEAVES = /^button (?:Close|Cancel|Back|Keep|Not now|Done)/;
/** The technician who has a job in the seed, and that job (job-contractor-a): the app's own user has none. */
const TECHNICIAN = "tech-external-a";
const JOB = "/technician/jobs/41de64d5-73e5-52a7-bdd1-7c6c2cf13cf6";
const PER_PAGE = 40;
/** Of the links that differ only in the record they name (a table's rows), so many are followed on a page. */
const PER_RECORD = 2;
const RECORD = /[\da-f]{8}-[\da-f]{4}-[\da-f-]{22}/g;
/** The fields, the links and the dialogs' buttons take long: Chromium's run at night or by hand has them. */
const IS_FULL = process.env.GITHUB_EVENT_NAME !== "pull_request" && (process.env.E2E_BROWSER ?? "chromium") === "chromium";

/** A URL of a screen and what the screen's other URLs already operated. */
interface Screen { path: string; done: Done }
interface Done { pressed: Set<string>; filled: Set<string>; followed: Set<string>; records: Map<string, number> }

/** The screens the app links to, one URL per route, tab and kind of query. */
async function screensOf(page: Page, app: App): Promise<Screen[]> {
  const all = routes(app.id);
  const found = new Map<string, Screen>();
  const done = new Map<string, Done>();
  const queue = [app.home, "/notifications", "/settings/preferences", ...(app.id === "technician" ? [JOB] : [])];
  const read = new Set<string>();
  while (queue.length > 0) {
    const path = must(queue.shift());
    const url = new URL(path, app.url);
    const route = all.find((r) => r.pattern.test(url.pathname));
    const key = `${route?.path ?? url.pathname}?${url.searchParams.get("tab") ?? ""}&${[...new Set(url.searchParams.keys())].toSorted((a, b) => a.localeCompare(b)).join("&")}`;
    if (!route || found.has(key) || read.has(path)) continue;
    read.add(path);
    await open(page, path);
    const before = done.get(route.path) ?? { pressed: new Set(), filled: new Set(), followed: new Set(), records: new Map() };
    done.set(route.path, before);
    found.set(key, { path, done: before });
    const links = await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    queue.push(...links.filter((href) => href.startsWith(app.home)));
  }
  return found.values().toArray();
}

/** The controls in their order, as their names without numbers: a row's "Open INV-0012" is one control. */
const namesOf = (controls: Locator) => controls.evaluateAll((els) => els.map((el) => {
  const name = (el.getAttribute("aria-label") ?? el.textContent).replaceAll(/\s+/g, " ").trim();
  return `${el.getAttribute("role") ?? el.tagName.toLowerCase()} ${name.replaceAll(/\d+/g, "#").slice(0, 60)}`;
}));

/** The pages and tabs being read: one that comes late would take the place of what the next press opened. */
const reading = new Set<Request>();

/** Opens a page and waits until its content has taken the skeleton's place, which can be after the page's load (IR978).
WebKit stops the opening when the link pressed before it is only now followed: it is then opened again. */
async function open(page: Page, url: string) {
  await page.goto(url).catch(async (error: unknown) => {
    if (!String(error).includes("interrupted by another navigation")) throw error;
    await page.goto(url);
  });
  await expect(page.locator(LOADING)).toHaveCount(0, { timeout: 15_000 });
  reading.clear();
}

/** What lies over a control that did not take a press. */
const whyNot = (error: unknown) => String(error).split("\n").find((l) => l.includes("intercepts"))?.trim();

/** Presses the control of this name and returns why it cannot be, if so; one that is gone has nothing to answer. */
async function press(controls: Locator, name: string, isAgain = false): Promise<string | undefined> {
  const names = await namesOf(controls);
  const at = names.indexOf(name);
  if (at === -1) return undefined;
  try {
    await controls.nth(at).click({ timeout: 3000 });
    return undefined;
  } catch (error) {
    // the list may have been drawn anew meanwhile: the control is pressed at its new place
    return isAgain ? whyNot(error) ?? "cannot be pressed" : press(controls, name, true);
  }
}

/** A moment for what a press starts, and until the page or tab it opens is there. */
async function settle(page: Page) {
  const moment = () => page.evaluate(() => new Promise<void>((done) => { setTimeout(done, 150); })).catch(() => { /* another page */ });
  await moment();
  if (reading.size === 0) return;
  await expect.poll(() => reading.size, { timeout: 15_000 }).toBe(0);
  await moment();
}

/** Fills in each field once, also those that appear meanwhile. */
async function fillIn(page: Page, scope: Locator, say: (what: string) => void, filled = new Set<string>()) {
  const fields = scope.locator(FIELDS);
  const most = filled.size + PER_PAGE;
  while (filled.size < most) {
    const found = await fields.evaluateAll((els) => els.map((el) => {
      const label = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el.labels?.[0]?.textContent : el.textContent;
      const type = el.getAttribute("role") ?? (el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase());
      const choice = el instanceof HTMLSelectElement ? [...el.options].findLast((o) => !o.disabled)?.value : undefined;
      return { name: `${type} ${el.getAttribute("aria-label") ?? label ?? ""}`.replaceAll(/\d+/g, "#").slice(0, 60), type, choice };
    }));
    const next = found.find((f) => !filled.has(f.name));
    if (!next) return;
    filled.add(next.name);
    const field = fields.nth(found.indexOf(next));
    const fill = () => {
      if (next.choice !== undefined) return field.selectOption(next.choice, { timeout: 3000 });
      return TOGGLES.has(next.type) ? field.click({ timeout: 3000 }) : field.fill(VALUES.get(next.type) ?? "Test", { timeout: 3000 });
    };
    await fill().catch((error: unknown) => { say(`${next.name}: ${whyNot(error) ?? "cannot be filled in"}`); });
    await settle(page);
    if (FAILED_PAGE.test(await page.locator("body").innerText())) { say(`${next.name}: the page failed`); return; }
  }
}

/** Fills in the open dialog and presses its buttons, those that leave it last. */
async function useDialog(page: Page, say: (what: string) => void) {
  const dialog = page.locator(DIALOG).last();
  const buttons = dialog.locator("button:visible:enabled");
  const path = new URL(page.url()).pathname;
  const pressed = new Set<string>();
  await fillIn(page, dialog, say);
  while (pressed.size < PER_PAGE && await page.locator(DIALOG).count() > 0 && new URL(page.url()).pathname === path) {
    const names = await namesOf(buttons);
    const left = names.filter((n) => !pressed.has(n));
    const name = left.find((n) => !LEAVES.test(n)) ?? left[0];
    if (name === undefined) return;
    pressed.add(name);
    const why = await press(buttons, name);
    if (why) say(`${name}: ${why}`);
    await settle(page);
    if (FAILED_PAGE.test(await page.locator("body").innerText())) { say(`${name}: the page failed`); return; }
  }
}

/** Follows each link of the page once: the page it leads to opens. */
async function followLinks(page: Page, start: string, say: (what: string) => void, { followed, records }: Done) {
  const links = page.locator(LINKS);
  const most = followed.size + PER_PAGE;
  await open(page, start);
  await settle(page);
  while (followed.size < most) {
    const names = await namesOf(links);
    const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
    const found = names.map((name, at) => {
      const url = new URL(hrefs.at(at) ?? "", start).href;
      return { name, url, kind: url.replaceAll(RECORD, "#") };
    });
    const next = found.find((l) => !followed.has(l.name) && (l.kind === l.url || (records.get(l.kind) ?? 0) < PER_RECORD));
    if (!next) return;
    followed.add(next.name);
    records.set(next.kind, (records.get(next.kind) ?? 0) + 1);
    const why = await press(links, next.name);
    if (why) say(`${next.name}: ${why}`);
    else if (next.url !== start) {
      await page.waitForURL((url) => url.href !== start, { waitUntil: "commit", timeout: 15_000 })
        .catch(() => { say(`${next.name}: does not open ${next.url}`); });
    }
    await settle(page);
    if (FAILED_PAGE.test(await page.locator("body").innerText())) say(`${next.name}: ${next.url} failed`);
    await open(page, start);
  }
}

/** Presses each control of one page once, fills in its fields and returns what went wrong. */
async function pressAll(page: Page, { path, done }: Screen, dialogs: Set<string>): Promise<string[]> {
  const wrong: string[] = [];
  const { pressed } = done;
  const most = pressed.size + PER_PAGE;
  const controls = page.locator(CONTROLS);
  await open(page, path);
  const start = page.url();
  while (pressed.size < most) {
    const names = await namesOf(controls);
    const name = names.find((n) => !pressed.has(n));
    if (name === undefined) break;
    pressed.add(name);
    const say = (what: string) => { wrong.push(`${path}: ${name}: ${what}`); };
    const why = await press(controls, name);
    if (why) say(why);
    await settle(page);
    if (FAILED_PAGE.test(await page.locator("body").innerText())) say("the page failed");
    if (await page.locator(DIALOG).count() > 0) {
      const text = await page.locator(DIALOG).last().innerText({ timeout: 3000 }).catch(() => "");
      const title = text.split("\n", 1).join("").replaceAll(/\d+/g, "#");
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
      // the same dialog opens from many screens: it is used once
      if (IS_FULL && !dialogs.has(title)) {
        dialogs.add(title);
        await press(controls, name);
        await settle(page);
        if (await page.locator(DIALOG).count() > 0) await useDialog(page, say);
        await open(page, start);
      }
    }
    if (page.url() === start) await page.keyboard.press("Escape"); // a menu or a list it opened
    else await open(page, start);
  }
  if (!IS_FULL) return wrong;
  await open(page, start);
  await fillIn(page, page.locator("main"), (what) => { wrong.push(`${path}: ${what}`); }, done.filled);
  await followLinks(page, start, (what) => { wrong.push(`${path}: ${what}`); }, done);
  return wrong;
}

test("every button, tab, disclosure and field answers", async ({ page, app }) => {
  test.setTimeout(2_400_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!CANCELLED_LOAD.test(e.message)) errors.push(`${page.url()}: ${e.message}`); });
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    const isWrite = route.request().method() !== "GET" && (headers["next-action"] !== undefined || headers["idempotency-key"] !== undefined);
    await (isWrite || route.request().url().includes("/bff/auth/logout") ? route.abort() : route.fallback());
  });
  page.on("request", (r) => { if (r.url().includes("_rsc=")) reading.add(r); });
  page.on("requestfinished", (r) => { reading.delete(r); });
  page.on("requestfailed", (r) => { reading.delete(r); });
  const wrong: string[] = [];
  await signIn(page, app, app.id === "technician" ? TECHNICIAN : app.user); // its own: the presses of the app before can take longer than a sign-in lasts unused (IR976)
  const screens = await screensOf(page, app);
  const dialogs = new Set<string>();
  for (const screen of screens) wrong.push(...(await pressAll(page, screen, dialogs)));
  expect.soft(wrong, "controls that did not answer a press").toEqual([]);
  expect(errors, "page errors").toEqual([]);
  expect(screens.length).toBeGreaterThan(3);
});
