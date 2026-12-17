// The sign-in of each app (FR-X01, IR790): /login leads straight to the identity provider's one sign-in page; a forgotten
// password is reset there, and its e-mail reaches the inbox.
import { test, expect } from "../../fixtures/test";
import { emailOf, startSignIn } from "../../fixtures/auth";
import { inboxAvailable, mailsTo } from "../../fixtures/mailpit";
import { expectInter } from "../../fixtures/theme";

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("/login leads straight to the identity provider's one page for the address and the password", async ({ page, app }) => {
    await page.goto("/login");
    await expect(page.locator("#password")).toBeVisible();
    await startSignIn(page, emailOf(app.user));
    await expect(page.locator("#username")).toHaveValue(emailOf(app.user));
    await expect(page.locator('form[action="/bff/auth/login"]')).toHaveCount(0); // no sign-in page of the app in between
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the ${colorScheme} sign-in loads Inter and keeps the button and keyboard focus visible on a phone`, async ({ page }) => {
      const dark = colorScheme === "dark";
      const accent = dark ? "rgb(22, 199, 214)" : "rgb(0, 32, 96)";
      const label = dark ? "rgb(6, 11, 24)" : "rgb(255, 255, 255)";
      await page.setViewportSize({ width: 360, height: 800 });
      await page.emulateMedia({ colorScheme });
      await page.goto("/login");
      const password = page.locator("#password");
      await expect(password).toBeVisible();
      await expectInter(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-family", /^"?Inter"?,/);
      const submit = page.locator("#kc-login");
      await expect(submit).toHaveCSS("background-color", accent);
      await expect(submit).toHaveCSS("color", label);
      await submit.hover();
      await expect(submit).toHaveCSS("background-color", dark ? "rgb(232, 238, 248)" : "rgb(23, 59, 124)");
      await expect(submit).toHaveCSS("color", label);
      await password.focus();
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus-visible");
      await expect(focused).toHaveCSS("outline-color", accent);
      await expect(focused).not.toHaveCSS("outline-style", "none");
      await expect(focused).not.toHaveCSS("outline-width", "0px");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    });
  }

  test("a forgotten password is reset on the identity provider's pages: the e-mail reaches the inbox", async ({ page, app }) => {
    test.skip(app.id !== "customer", "one app is enough: every app leads to the same identity provider");
    test.skip(!(await inboxAvailable()), "no inbox on this stack");
    const email = emailOf("customer-b");
    const before = await mailsTo(email);
    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await page.locator("#username").fill(email);
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText(/receive an email|instructions/i).first()).toBeVisible();
    await expect.poll(() => mailsTo(email), { timeout: 30_000 }).toBeGreaterThan(before);
  });
});
