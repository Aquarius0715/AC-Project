// HQ billing (FR-A08, DD-A08, SCR-A08, Figma Admin 38:7, IR321): the billing months are a URL filter (from / to,
// Kuala Lumpur months) and the paid tile then counts the period; the invoice's related restriction is named, without a
// link for hq-operator (no restriction.* permission). The seed has one invoice, INV-202608-0001 (August 2026,
// overdue), the cause of Demo Customer A's applied restriction. Nothing is paid, reminded or created.
import { test, expect } from "../../fixtures/test";
import { expectAccessible } from "../../fixtures/a11y";
import { selectForURL } from "../../fixtures/select";

test("billing months filter the invoices and the related restriction is locked for a role without Restrictions", async ({ page }) => {
  await page.goto("/admin/billing?from=2026-08&to=2026-08");
  const main = page.getByRole("main");
  await expect(main).toContainText("Paid in period");
  await expect(main).toContainText("Aug 2026");
  await expect(main.getByRole("button", { name: /INV-202608-0001/ })).toBeVisible();
  await expect(main.getByLabel("Billing months from")).toHaveValue("2026-08");

  // the related restriction: hq-operator has no restriction.* permission, so the card names the restriction and says
  // the role can't open Restrictions instead of linking it (the link for a restriction role: access.test.ts)
  const related = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Related restriction", exact: true }) });
  await expect(related).toContainText("This invoice is a cause of this restriction.");
  await expect(related).toContainText("Your role can’t open Restrictions");
  await expect(related.getByRole("link", { name: "Open restriction" })).toHaveCount(0);

  // a month without invoices, then all months again
  await page.goto("/admin/billing?from=2026-09&to=2026-09");
  await expect(main.getByRole("heading", { name: "No invoices" })).toBeVisible();
  await main.getByRole("button", { name: "All months" }).click();
  await page.waitForURL((u) => !u.searchParams.has("from") && !u.searchParams.has("to"));
  await expect(main).toContainText("in this scope");
  await expect(main.getByRole("button", { name: /INV-202608-0001/ })).toBeVisible();

  // a reversed range is not sent: the fields say why and the URL keeps the last valid period
  await page.goto("/admin/billing?from=2026-08");
  // filled again until the page has hydrated: a value typed before that never reaches the form's checks (a busy CI
  // runner hydrates late; 67b7072)
  await expect(async () => {
    await main.getByLabel("Billing months to").fill("");
    await main.getByLabel("Billing months to").fill("2026-07");
    await expect(main).toContainText("The first month must not be after the last", { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  expect(new URL(page.url()).searchParams.has("to")).toBe(false);
});

// Record manual payment (FR-A08, IR447): the seed invoice has no payment started, so HQ may record one received
// outside the app. The dialog takes only the full invoice amount, a reference and a reason; it refuses before any call
// otherwise and stays open. Nothing is recorded: the dialog is cancelled.
test("a manual payment takes only the full amount, a reference and a reason", async ({ page }) => {
  let sent = false;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/admin/billing")) sent = true;
  });
  await page.goto("/admin/billing?from=2026-08&to=2026-08");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /INV-202608-0001/ }).click();
  await expect(main).toContainText("The customer has not started a payment.");
  await main.getByRole("button", { name: "Record manual payment…" }).click();

  const dialog = page.getByRole("dialog", { name: "Record manual payment" });
  await expectAccessible(page, '[role="dialog"]');
  const amount = dialog.getByLabel("Amount (must equal invoice — full payment only)");
  const full = await amount.inputValue();
  expect(full).toMatch(/^\d+\.\d{2}$/);

  // nothing filled in: the reference and the reason are asked for, the prefilled amount is the invoice's
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(dialog).toContainText("Reference is required");
  await expect(dialog).toContainText("A reason is required");
  await expect(dialog).not.toContainText("Must equal");

  // a part payment is refused even with a reference and a reason
  await dialog.getByLabel("Reference").fill("e2e-manual-not-sent");
  await dialog.getByLabel("Reason").fill("E2E: must not be sent");
  await amount.fill((Number(full) - 1).toFixed(2));
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await expect(dialog).toContainText("Must equal");
  await expect(dialog).not.toContainText("Reference is required");
  await expect(dialog).toBeVisible();
  expect(sent).toBe(false);

  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(main).toContainText("Overdue");
  expect(sent).toBe(false);
});

// Contractor payouts (FR-A23, DD-A23, Figma Admin 699:22119, IR322): the period, contractor and status filters live in
// the URL; Generate drafts takes only a month that has ended (the seed has no statements). Nothing is generated.
test("the payouts filters live in the URL and Generate drafts takes only an ended month", async ({ page }) => {
  await page.goto("/admin/billing?tab=payouts");
  const main = page.getByRole("main");
  await expect(main.getByRole("tab", { name: /^Contractor payouts/ })).toHaveAttribute("aria-selected", "true");
  // the filters hydrate after the shell: a choice made before that never reaches the URL (WebKit, nightly 47733751767)
  await selectForURL(page, main.getByLabel("Contractor"), { label: "Demo Contractor A" }, /contractorOrgId=[0-9a-f-]{36}/);
  await selectForURL(page, main.getByLabel("Status"), { label: "Approved" }, /status=approved/);
  await expect(main.getByText("No statement matches these filters.")).toBeVisible();
  await main.getByRole("button", { name: "Clear the filters" }).click();
  await page.waitForURL((u) => !u.searchParams.has("contractorOrgId") && !u.searchParams.has("status"));

  // Generate drafts: the last month that has ended is the default; a month still running is refused before any call
  await main.getByRole("button", { name: "Generate drafts" }).click();
  const dialog = page.getByRole("dialog");
  await expectAccessible(page, '[role="dialog"]'); // the open dialog (IR360)
  const month = dialog.getByLabel("Month");
  await expect(month).toHaveValue(/^\d{4}-\d{2}$/);
  await month.fill("2099-01");
  await expect(dialog).toContainText("Only a month that has ended (Kuala Lumpur) can be generated");
  await expect(dialog.getByRole("button", { name: "Generate drafts" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  // a statement the filtered list does not hold
  await page.goto("/admin/billing?tab=payouts&statementId=00000000-0000-4000-8000-000000000000");
  await expect(main.getByRole("heading", { name: "That statement is not in this list" })).toBeVisible();
});
