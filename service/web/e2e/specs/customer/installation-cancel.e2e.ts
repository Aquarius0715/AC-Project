// The owner cancels an installation request HQ has not decided yet (FR-C20, DEC-107). HQ's answer to one is
// scenarios/installation-request.e2e.ts. A run leaves one cancelled request.
import { test, expect } from "../../fixtures/test";

test("the owner sends an installation request and cancels it", async ({ page }) => {
  await page.goto("/customer/installations");
  await page.getByRole("button", { name: "New request" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Note (optional)").fill(`E2E cancelled ${String(Date.now())}`);
  await dialog.getByRole("button", { name: "Send request" }).click();
  const sent = page.getByText(/^Request \S+ sent — HQ will decide/).first();
  await expect(sent).toBeVisible();
  const toast = await sent.innerText();
  const number = toast.replace(/^Request (\S+) sent[\s\S]*$/, "$1");
  const row = page.getByRole("row").filter({ hasText: number });
  await expect(row).toContainText("Submitted");
  await row.getByRole("button", { name: "Cancel request" }).click();
  await expect(dialog).toContainText("Once cancelled, the request can’t be reopened.");
  await dialog.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText(`Request ${number} cancelled`).first()).toBeVisible();
  await expect(row).toContainText("Cancelled");
  await expect(row.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
});
