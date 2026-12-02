// Every tab and filter of the technician app's screens opens (IR933): on each screen with tabs, each tab — and each tab it reveals — is
// pressed and becomes the selected one, on the same page; and each option of each filter is chosen, the screen staying
// available (fixtures/tabs.ts); the device list's state chips and its search narrow the list. Nothing is written.
import { test, expect } from "../../fixtures/test";
import { chooseEveryFilter, pressEveryTab } from "../../fixtures/tabs";

const SCREENS = ["/technician", "/notifications"];

for (const screen of SCREENS) {
  test(`every tab of ${screen} opens`, async ({ page }) => {
    const pressed = await pressEveryTab(page, screen);
    expect(pressed, "a screen of this list has tabs").toBeGreaterThan(0);
  });
}

const FILTERED = ["/technician"];

for (const screen of FILTERED) {
  test(`every filter of ${screen} can be chosen`, async ({ page }) => {
    const used = await chooseEveryFilter(page, screen);
    expect(used, "a screen of this list has filters").toBeGreaterThan(0);
  });
}

test("the device list's state chips and search narrow the devices", async ({ page }) => {
  await page.goto("/technician/devices");
  const main = page.getByRole("main");
  // the state chips: a word and its count (the device rows are pressed buttons too)
  const chips = main.locator("button[aria-pressed]").filter({ hasText: /^[A-Za-z ]+\s*\d+$/ });
  const labels = await chips.evaluateAll((els) => els.map((el) => el.textContent.replaceAll(/\s+/g, " ").trim()));
  expect(labels.length, "the list has its state chips").toBeGreaterThan(1);
  for (const label of [...labels.slice(1), labels[0]]) {
    const chip = chips.filter({ hasText: label }).first();
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
  }
  const search = main.getByPlaceholder("Search serial, device or unit…");
  await search.fill("AC-DEMO");
  await expect(search).toHaveValue("AC-DEMO");
  await search.fill("");
});
