import { expect, test } from "../../fixtures/test";
import { expectInter } from "../../fixtures/theme";

for (const width of [360, 1920]) {
  test(`the overview uses the shared theme at ${String(width)} px`, async ({ page, app }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(app.home);
    await expectInter(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toHaveCSS("outline-color", "rgb(0, 32, 96)");
    await expect(skip).toHaveCSS("outline-width", "2px");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    if (width === 360) await page.getByRole("button", { name: "Open menu" }).click();
    const selected = page.getByRole("navigation", { name: "Main menu" }).locator('a[aria-current="page"]');
    await expect(selected).toHaveCSS("color", "rgb(0, 32, 96)");
    await expect(selected).toHaveCSS("background-color", "rgb(232, 238, 248)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
