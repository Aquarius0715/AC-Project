// Choosing in a select. A list that grows with use is a search select (IR1041): `choose` types the option's text and
// clicks it in the list, which opens over the page (also over a dialog). A short fixed list stays a native select.
// Choosing in a select that writes the URL (the scope bar: customer, property, unit): a select in a part of the page
// that hydrates after the shell can drop a change made just before (a busy CI runner: alert-policies, Dependabot #7 and
// #23), and the URL never follows; choosing again until it does keeps the test about the screen, not the timing.
import { expect, type Locator, type Page } from "@playwright/test";

const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** The list of the search select `input`, opened. */
async function opened(input: Locator): Promise<Locator> {
  await input.click();
  const name = await input.getAttribute("aria-label");
  const list = input.page().getByRole("listbox", name === null ? undefined : { name, exact: true });
  await expect(list).toBeVisible();
  return list;
}

/** Chooses the option whose text starts with `label` (its details may follow), or matches it, in the search select
`input`. A text is typed first, so the option is found also beyond the first 20. */
export async function choose(input: Locator, label: string | RegExp): Promise<void> {
  const list = await opened(input);
  if (typeof label === "string") await input.fill(label);
  await list.getByRole("option", { name: typeof label === "string" ? new RegExp(`^${escaped(label)}`) : label }).first().click();
  if (typeof label === "string") await expect(input).toHaveValue(label);
}

/** The labels a search select lists first (up to 20), without their details. */
export async function optionLabels(input: Locator): Promise<string[]> {
  const list = await opened(input);
  await input.fill("");
  const labels = await list.getByRole("option").evaluateAll((els) => els.map((o) => (o.querySelector(":scope .flex-col > span:first-child") ?? o).textContent.trim()));
  await input.press("Escape");
  return labels;
}

/** Whether `select` is a native select (a short fixed list), not a search select. */
const isNative = async (select: Locator) => (await select.evaluate((el) => el.tagName)) === "SELECT";

export async function selectForURL(page: Page, select: Locator, option: string | { label: string }, url: RegExp): Promise<void> {
  await expect(async () => {
    if (await isNative(select)) await select.selectOption(option);
    else await choose(select, typeof option === "string" ? option : option.label);
    await page.waitForURL(url, { timeout: 5000 });
  }).toPass({ timeout: 60_000 });
}
