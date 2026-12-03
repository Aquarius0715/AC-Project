// The identity provider's account page (the portal's Account link) opens for each role's demo account (IR950): the realm
// file's users had no account roles, and it answered 401 right after the sign-in. Nothing is changed.
import { test, expect } from "../../fixtures/test";
import { emailOf, signIn } from "../../fixtures/auth";

test("the account page opens after the sign-in", async ({ browser, app }) => {
  await using context = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto(`${app.url}/login`); // leads to the identity provider
  const provider = new URL(page.url()).origin;
  await signIn(page, app);
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/realms/ac/account/" && r.request().resourceType() === "fetch");
  await page.goto(`${provider}/realms/ac/account`);
  const answer = await answered;
  expect(answer.status()).toBe(200);
  await expect(page.getByRole("textbox", { name: "Email" })).toHaveValue(emailOf(app.user));
});
