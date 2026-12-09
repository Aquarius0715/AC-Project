// Every tab of a screen opens (IR933): each tab in the main region is pressed in turn and must become the selected one,
// with the screen still the same page. A tab that a pressed tab reveals (a sub-view's own tabs) is pressed too. Tabs only
// choose what is shown, so nothing is written.
import { expect, type Locator, type Page } from "@playwright/test";

const escaped = (s: string) => s.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
const LIMIT = 40; // a screen with more tabs than this is a loop, not a screen

const tabNames = async (page: Page): Promise<string[]> => {
  const tabs = page.getByRole("main").getByRole("tab");
  // the label without its count badge: the count can load after the tab, and change
  const names = await tabs.evaluateAll((els) => els.filter((el) => el.getAttribute("aria-disabled") !== "true" && !el.hasAttribute("disabled"))
    .map((el) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("")));
  return names.map((n) => n.replaceAll(/\s+/g, " ").trim()).filter(Boolean);
};

/** Opens the screen and presses each of its tabs; returns how many were pressed. */
export async function pressEveryTab(page: Page, screen: string): Promise<number> {
  await page.goto(screen);
  // the tabs can be drawn after the navigation ends: counted once the first is on screen, as the filters below (IR948)
  await page.getByRole("main").getByRole("tab").first().waitFor({ state: "visible" });
  const path = new URL(page.url()).pathname;
  const pressed = new Set<string>();
  for (let round = 0; round < LIMIT; round++) {
    const names = await tabNames(page);
    const next = names.find((name) => !pressed.has(name));
    if (next === undefined) break;
    pressed.add(next);
    const tab = page.getByRole("main").getByRole("tab").filter({ hasText: new RegExp(String.raw`^\s*${escaped(next)}\s*(\d+|—)?\s*$`) }).first();
    // a click before the page is hydrated is lost: press again until the tab is the selected one. A tab in the URL waits
    // for the server's page, which a long period (the overview's 30 days of the mock fleet) makes slow
    await expect(async () => {
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 10_000 });
    }).toPass({ timeout: 60_000 });
    expect(new URL(page.url()).pathname, `the tab ${next} stays on ${path}`).toBe(path);
  }
  return pressed.size;
}

/** Chooses the first options of one filter in turn, then its first again; one that an earlier choice hid is left. */
async function chooseEach(page: Page, name: string) {
  const main = page.getByRole("main");
  const select = main.getByRole("combobox", { name, exact: true }).first();
  if ((await select.count()) === 0) return;
  if ((await select.getAttribute("data-value")) !== null) {
    await chooseEachSearched(page, select);
    return;
  }
  const values = await select.locator("option:not([disabled])").evaluateAll((els) => els.map((el) => el.getAttribute("value") ?? el.textContent));
  for (const value of [...values.slice(0, OPTIONS), values[0]]) {
    if (value === undefined || (await select.count()) === 0) return;
    await select.selectOption(value);
    await expect(main).not.toContainText("This page isn’t available");
  }
}

// Opens the list and clicks the option. A screen that refreshes its data can draw the list again under the click (the
// customer overview, IR1057: "element was detached from the DOM" until the timeout), so a click that does not land in a
// few seconds closes the list and opens it again, three times at most.
async function pickOnce(input: Locator, option: Locator) {
  for (let attempt = 1; ; attempt++) {
    await input.click();
    if ((await option.count()) === 0) {
      await input.press("Escape");
      return;
    }
    try {
      await option.click({ timeout: 10_000 });
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      await input.press("Escape");
    }
  }
}

// A search select (IR1041): its list is opened and each of its first options clicked by its id. An option a choice took
// away (a unit added to a comparison) is skipped.
async function chooseEachSearched(page: Page, input: Locator) {
  const main = page.getByRole("main");
  const option = (id: string) => page.locator(`[role="option"][data-value="${id}"]:not([aria-disabled="true"])`);
  await input.click();
  const ids = await page.locator('[role="listbox"] [role="option"]:not([aria-disabled="true"])').evaluateAll((els) => els.map((el) => (el instanceof HTMLElement ? el.dataset.value : undefined) ?? ""));
  await input.press("Escape");
  for (const id of [...ids.slice(0, OPTIONS), ids[0]]) {
    if (id === undefined || (await input.count()) === 0) return;
    await pickOnce(input, option(id));
    await expect(main).not.toContainText("This page isn’t available");
  }
}

const PICKERS = /^(Date|Hour|Minute|From|To)\b/; // the parts of a date and time, not filters
const OPTIONS = 8; // the first options of a long list (customers, units) are enough

// Opens the screen and chooses each option of each filter in its main region (a native select or a search select outside
// a dialog), the first again at the end; the screen must stay available. Returns how many filters were used.
export async function chooseEveryFilter(page: Page, screen: string): Promise<number> {
  await page.goto(screen);
  const main = page.getByRole("main");
  // the list's filters are drawn with its data: counted once the first is on screen, not right after the navigation
  // (a hosted run counted 0 on /partner/jobs and /customer/energy, IR942)
  const controls = main.locator("select, input[data-value]");
  await controls.first().waitFor({ state: "visible" });
  const names = await controls.evaluateAll((els) => els.filter((el) => el.closest('[role="dialog"]') === null && el.getBoundingClientRect().width > 0).map((el) => el.getAttribute("aria-label") ?? ""));
  const filters = names.filter((name) => name !== "" && !PICKERS.test(name));
  for (const name of filters) await chooseEach(page, name);
  return filters.length;
}
