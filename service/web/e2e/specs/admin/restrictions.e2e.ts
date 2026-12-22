// HQ restrictions (FR-A09, DD-A09, SCR-A09, Figma Admin 38:8, IR321): signed in as the restriction manager in its own
// browser context, the Cause invoice filter offers the invoices that restrictions cite and keeps the choice in the URL
// (invoiceId); each unit of the selected restriction links its unit screen (Details). The last test schedules a
// restriction and cancels it before it runs (FR-A10). Nothing is executed or released.
import { choose } from "../../fixtures/select";
import type { BrowserContext } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { signIn } from "../../fixtures/auth";

const MANAGER = "hq-restriction-manager"; // restriction.read / .write / .override, asset.read (demo seed)
let context: BrowserContext | null = null;

test.afterEach(async () => {
  await context?.close();
  context = null;
});

test("the cause invoice filter and the units' Details links", async ({ browser, app }) => {
  test.setTimeout(120_000); // a one-time code is accepted once per 30 s window, so the sign-in may wait for the next one
  context = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] } }); // not the project's hq-operator session
  const page = await context.newPage();
  await signIn(page, app, MANAGER);
  await page.goto("/admin/restrictions");
  const main = page.getByRole("main");
  const cause = main.getByRole("combobox", { name: "Cause invoice" });
  await expect(cause.locator("option")).toContainText(["All cause invoices", "INV-202608-0001 · Demo Customer A"]);
  await cause.selectOption({ label: "INV-202608-0001 · Demo Customer A" });
  await page.waitForURL(/invoiceId=[0-9a-f-]{36}/);
  const list = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Restrictions", exact: true }) });
  await expect(list.locator("button[aria-pressed]").first()).toBeVisible();
  // the screen's notes name no spec IDs (IR595)
  await expect(main).toContainText("Retry and Reconcile appear only for units that are pending, failed or waiting for reconciliation.");
  await expect(main).not.toContainText(/\((?:IR|SR)\d+\)/);

  // the selected restriction's units open their unit screen, which finds the customer itself
  const units = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Units", exact: true }) });
  const details = units.getByRole("link", { name: "Details", exact: true }).first();
  await expect(details).toHaveAttribute("href", /^\/admin\/units\?unitId=[0-9a-f-]{36}$/);
  await details.click();
  await page.waitForURL(/\/admin\/units\?customerId=[0-9a-f-]{36}&unitId=[0-9a-f-]{36}$/);

  // an invoice no restriction cites stays selectable from a link and says so
  await page.goto("/admin/restrictions?invoiceId=00000000-0000-4000-8000-000000000000");
  await expect(main.getByRole("combobox", { name: "Cause invoice" })).toContainText("no restriction cites it");
  await expect(main.getByRole("heading", { name: "No restrictions" })).toBeVisible();
});

test("a restriction is scheduled with a day's notice and cancelled before it runs", async ({ browser, app }) => {
  test.setTimeout(120_000); // the sign-in may wait for the next one-time code
  context = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await signIn(page, app, MANAGER);
  await page.goto("/admin/restrictions");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Schedule restriction" }).click();
  const dialog = page.getByRole("dialog");
  const schedule = dialog.getByRole("button", { name: "Schedule", exact: true });
  await schedule.click();
  for (const text of ["Choose an eligible RTO contract", "1–1000 characters, shown to the customer"]) await expect(dialog).toContainText(text);
  await choose(dialog.getByRole("combobox", { name: /^Contract \(eligible RTO\)/ }), /./);
  await dialog.getByRole("checkbox", { disabled: false }).first().check();
  await dialog.getByRole("textbox", { name: /^Reason shown to the customer/ }).fill("E2E: invoice overdue");
  await schedule.click();
  await expect(page.getByText("Restriction scheduled — the notice was sent").first()).toBeVisible();
  await page.waitForURL(/restrictionId=[0-9a-f-]{36}/);

  // before it runs, HQ cancels it with a reason
  await main.getByRole("link", { name: "Exception / override" }).click();
  await page.waitForURL(/\/admin\/restrictions\/[0-9a-f-]{36}$/);
  await main.getByRole("button", { name: /restrictions\.cancel/ }).click();
  await main.getByRole("button", { name: "Cancel restriction", exact: true }).click();
  await expect(main).toContainText("A reason is required (1–1000 characters)");
  await main.getByRole("textbox", { name: /^Reason/ }).fill("E2E: scheduled by mistake");
  await main.getByRole("button", { name: "Cancel restriction", exact: true }).click();
  await expect(page.getByText("Cancellation recorded").first()).toBeVisible();
  await expect(main.getByText("Cancelled", { exact: true }).first()).toBeVisible();
});
