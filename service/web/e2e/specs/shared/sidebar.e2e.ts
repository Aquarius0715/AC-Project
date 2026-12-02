// The app frame's links (IR933): from the app's home, each link of the sidebar is clicked in turn and opens its own
// address, with no error page. The specs open their screens by URL, so the
// frame's links were otherwise never pressed. Like every shared spec it runs in each app's project. Nothing is written.
import { test, expect, FAILED_PAGE } from "../../fixtures/test";

test("every sidebar link opens its page", async ({ page, app }) => {
  await page.goto(app.home);
  const sidebar = page.locator("aside");
  const hrefs = await sidebar.locator('a[href^="/"]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getAttribute("href") ?? ""));
  const links = [...new Set(hrefs.filter(Boolean))];
  expect(links.length, "the sidebar has links").toBeGreaterThan(2);
  for (const href of links) {
    await sidebar.locator(`a[href="${href}"]`).first().click();
    const path = new URL(href, page.url()).pathname;
    await page.waitForURL((u) => u.pathname === path);
    await expect(page.locator("body")).not.toContainText(FAILED_PAGE);
  }
});
