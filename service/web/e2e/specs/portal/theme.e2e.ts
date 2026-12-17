import { expect, test } from "@playwright/test";
import { expectAccessible } from "../../fixtures/a11y";
import { expectInter } from "../../fixtures/theme";

for (const width of [360, 1920]) {
  test(`the public service links use the shared theme at ${String(width)} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expectInter(page);
    const customer = page.getByRole("link", { name: /^Customer/ });
    await expect(customer).toHaveAttribute("href", /\/login$/);
    await expect(customer).toHaveCSS("border-top-color", "rgb(118, 134, 155)");
    await customer.hover();
    await expect(customer).toHaveCSS("border-top-color", "rgb(0, 32, 96)");
    await page.keyboard.press("Tab");
    await expect(customer).toBeFocused();
    await expect(customer).toHaveCSS("outline-color", "rgb(0, 32, 96)");
    await expect(customer).toHaveCSS("outline-width", "2px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expectAccessible(page);
  });
}
