// The customer's monitoring (FR-C01, FR-C08, FR-C10, FR-X03): the overview counts the ACs as Running, Stopped or
// Unknown — offline counts as unknown, never as running — and Running opens the running ACs, from which an owner turns
// several off at once: the review lists each AC before anything is sent. That part needs two ACs that report as
// running, so it skips on a stack without the simulated devices (profile iot). The alerts keep the
// unresolved warnings under Needs attention with their next step, and filter by severity in the URL. Contracts &
// payments show the contract's units and invoices with a status filter in the URL. Nothing is sent, read or paid: the
// review is cancelled and no alert is opened (opening one marks it read).
import { test, expect } from "../../fixtures/test";
import { appears } from "../../fixtures/appears";
import { expectAccessible } from "../../fixtures/a11y";

test("the overview's Running opens the running ACs, and turning several off is reviewed first", async ({ page }) => {
  await page.goto("/customer");
  const main = page.getByRole("main");
  for (const tile of ["Running", "Stopped", "Unknown", "Needs attention"]) await expect(main.getByText(tile, { exact: true }).first()).toBeVisible();
  await expect(main).toContainText("Offline or missing data — counted here, never as running/normal");
  await main.getByRole("link", { name: "View running units" }).click();
  await expect(page).toHaveURL(/\/customer\/properties\?powerState=on/);
  await expect(main).toContainText("Power: Running");

  const turnOff = main.getByRole("button", { name: "Turn off running ACs…" });
  test.skip(!(await appears(turnOff)), "fewer than two ACs report as running: the simulated devices (profile iot) are not up");
  await turnOff.click();
  await main.getByRole("button", { name: "Review & turn off" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(/^Turn off \d+ selected ACs?\?$/);
  await expect(dialog).toContainText("there is no rollback across ACs");
  await expectAccessible(page, '[role="dialog"]');
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await main.getByRole("button", { name: "Back to the list" }).click();
  await expect(turnOff).toBeVisible();
});

test("the alerts keep unresolved warnings with their next step and filter by severity in the URL", async ({ page }) => {
  await page.goto("/customer/alerts");
  const main = page.getByRole("main");
  await expect(main).toContainText("Unresolved warnings & faults — stays here until resolved, even after you read it");
  await expect(main).toContainText("Possible open window");
  await expect(main).toContainText(/What to do: /);
  await expectAccessible(page);
  await main.getByRole("combobox", { name: "Severity" }).selectOption("critical");
  await page.waitForURL(/severity=critical/);
  await expect(main).not.toContainText("Possible open window");
  await main.getByRole("combobox", { name: "Severity" }).selectOption("warning");
  await page.waitForURL(/severity=warning/);
  await expect(main).toContainText("Possible open window");
  await expect(main.getByRole("link", { name: "View unit" }).first()).toHaveAttribute("href", /\/customer\/units\/[^?]+\?from=alerts/);
});

test("contracts & payments list the contract's units and filter its invoices in the URL", async ({ page }) => {
  await page.goto("/customer/payments");
  const main = page.getByRole("main");
  await expect(main).toContainText("Contract scope — equipment this contract relates to");
  await expect(main).toContainText("Contract expiry does not stop monitoring or control.");
  await expect(main).toContainText("Invoices for this contract");
  await main.getByRole("button", { name: "Paid", exact: true }).click();
  await page.waitForURL(/status=paid/);
  await expect(main.getByRole("link", { name: "Pay now" })).toHaveCount(0);
  await main.getByRole("button", { name: "All", exact: true }).click();
  await page.waitForURL((u) => !u.searchParams.has("status"));
  await expectAccessible(page);
});
