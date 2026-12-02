// The addresses that only lead elsewhere (E2E screen coverage, IR932): the bare address opens the role's Overview, and
// in API mode Forgot password goes to the sign-in, where the identity provider resets the password on its own pages
// (IR646, ForgotPasswordEntry).
import { test, expect } from "../../fixtures/test";

test("the bare address opens the role's Overview", async ({ page, app }) => {
  await page.goto("/");
  await expect(page).toHaveURL((url) => url.pathname === app.home);
  await expect(page.getByRole("banner")).toContainText(app.user);
});

test("Forgot password leads to the identity provider's sign-in", async ({ browser, app }) => {
  await using context = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/forgot-password");
  await expect(page.locator("#password")).toBeVisible(); // the provider's one sign-in page (IR790), with its reset link
  expect(new URL(page.url()).origin).not.toBe(new URL(app.url).origin);
});
