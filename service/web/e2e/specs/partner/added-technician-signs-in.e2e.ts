// IR461, IR463: a technician the contractor adds sets their password from the set-up e-mail (the local Mailpit inbox)
// and signs in to the technician app as themselves: the account the sign-in service opened carries the tenant,
// membership and role claims the apps read, so the app frame shows their role, name and company, and the contractor's
// list then shows them as Active. The contractor disables them: their open session is refused at once and the sign-in
// service refuses a new sign-in (business operation review 2026-10-15). The contractor removes them at the end.
// Skipped on a stack without Mailpit.
import { test, expect, FAILED_PAGE } from "../../fixtures/test";
import { APPS } from "../../fixtures/apps";
import { startSignIn } from "../../fixtures/auth";
import { inboxAvailable, setupLink } from "../../fixtures/mailpit";
import { must } from "../../fixtures/must";

test("a technician the contractor adds sets a password from the e-mail and signs in as themselves", async ({ page, app, browser }) => {
  test.skip(app.id !== "partner", "partner only");
  test.skip(!(await inboxAvailable()), "needs the local Mailpit inbox");
  const email = `e2e-signin-${String(Date.now())}@example.com`;
  await page.goto("/partner/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("E2E Signer");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("technician");
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByText(`E2E Signer added — a set-up e-mail is on its way to ${email}`).first()).toBeVisible();

  // the new technician, in a browser of their own: the e-mail's link, a password, then the technician app
  const link = await setupLink(email);
  const own = await browser.newContext({ storageState: { cookies: [], origins: [] } }); // not the contractor's sign-in
  const me = await own.newPage();
  const password = `E2e-${crypto.randomUUID()}`;
  await me.goto(link);
  // the identity provider may list the actions first: wait for that page or the password step (isVisible does not wait)
  const proceed = me.getByRole("link", { name: /Click here to proceed/ });
  await expect(proceed.or(me.locator("#password-new")).first()).toBeVisible();
  if (await proceed.isVisible()) await proceed.click();
  await me.locator("#password-new").fill(password);
  await me.locator("#password-confirm").fill(password);
  await me.locator("#password-new").press("Enter");
  await expect(me.getByText(/Your account has been updated/)).toBeVisible();
  const tech = must(APPS.find((a) => a.id === "technician"));
  await me.goto(`${tech.url}/login`);
  await startSignIn(me, email);
  await me.locator("#password").fill(password);
  await me.locator("#kc-login").click();
  await me.waitForURL((u) => u.origin === new URL(tech.url).origin && (u.pathname === tech.home || u.pathname.startsWith(tech.home + "/")));
  await expect(me.locator("body")).not.toContainText(FAILED_PAGE);
  await expect(me.getByText("Technician — E2E Signer").first()).toBeVisible(); // their own name and company, from their membership
  await expect(me.locator("aside")).toContainText(/Demo Contractor A/i);

  // the first sign-in made them active; the contractor disables them: the open session is refused at once, and the
  // sign-in service refuses a new sign-in (IR461)
  await page.reload();
  const row = page.getByRole("row").filter({ hasText: email });
  await expect(row).toContainText("Active");
  await row.getByRole("button", { name: "Disable" }).click();
  await dialog.getByLabel("Reason").fill("E2E: the old session must end");
  await dialog.getByRole("button", { name: "Disable" }).click();
  await expect(row).toContainText("Disabled");
  await me.reload();
  await expect(me.getByText("Technician — E2E Signer")).toHaveCount(0);
  // the sign-in service turns the account off when the identity service handles the change — an event, moments later:
  // sign in again until it says the account is disabled. The page is waited for before it is read: isVisible does not
  // wait, and on a slower stack (CI) the password form was not drawn yet, so it was never filled.
  const refused = me.getByText(/disabled/i).first();
  await expect(async () => {
    await me.goto(`${tech.url}/login`);
    await startSignIn(me, email);
    const form = me.locator("#password");
    await expect(form.or(refused).first()).toBeVisible({ timeout: 10_000 });
    if (await form.isVisible()) {
      await me.locator("#username").fill(email);
      await form.fill(password);
      await me.locator("#kc-login").click();
    }
    await expect(refused).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 90_000, intervals: [1000, 5000] });

  // the contractor enables them again: they sign in with the same password (the account opens moments later, as it closed)
  await row.getByRole("button", { name: "Enable" }).click();
  await dialog.getByLabel("Reason").fill("E2E: back at work");
  await dialog.getByRole("button", { name: "Enable" }).click();
  await expect(row).toContainText("Active");
  await expect(async () => {
    await me.goto(`${tech.url}/login`);
    const form = me.locator("#password");
    const signedIn = me.getByText("Technician — E2E Signer").first();
    if (!(await signedIn.isVisible())) {
      await startSignIn(me, email);
      await expect(form).toBeVisible({ timeout: 10_000 });
      await me.locator("#username").fill(email);
      await form.fill(password);
      await me.locator("#kc-login").click();
    }
    await expect(signedIn).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000, intervals: [1000, 5000] });
  await own.close();

  // the contractor removes them
  await row.getByRole("button", { name: "Remove" }).click();
  await dialog.getByLabel("Reason").fill("E2E: the sign-in was checked");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
});
