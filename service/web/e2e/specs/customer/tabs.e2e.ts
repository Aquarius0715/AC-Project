// Every tab and filter of the customer app's screens opens (IR933): on each screen with tabs, each tab — and each tab it reveals — is
// pressed and becomes the selected one, on the same page; and each option of each filter is chosen, the screen staying
// available (fixtures/tabs.ts). Nothing is written.
import { test, expect } from "../../fixtures/test";
import { chooseEveryFilter, pressEveryTab } from "../../fixtures/tabs";

const SCREENS = ["/customer", "/customer/alerts", "/customer/energy", "/customer/maintenance", "/customer/air-quality", "/notifications"];

for (const screen of SCREENS) {
  test(`every tab of ${screen} opens`, async ({ page }) => {
    const pressed = await pressEveryTab(page, screen);
    expect(pressed, "a screen of this list has tabs").toBeGreaterThan(0);
  });
}

const FILTERED = ["/customer", "/customer/alerts", "/customer/energy"];

for (const screen of FILTERED) {
  test(`every filter of ${screen} can be chosen`, async ({ page }) => {
    const used = await chooseEveryFilter(page, screen);
    expect(used, "a screen of this list has filters").toBeGreaterThan(0);
  });
}
