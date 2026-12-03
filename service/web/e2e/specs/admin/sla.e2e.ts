// HQ SLA targets (FR-A22, DD-A22, Figma Admin 06-10): a target outside its range is refused, and the same values as before
// are saved as a new version, which changes nothing for the jobs.
import { test, expect } from "../../fixtures/test";

test("SLA targets are checked and saved as a new version", async ({ page }) => {
  await page.goto("/admin/jobs?tab=sla");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Edit SLA targets" }).click();
  const dialog = page.getByRole("dialog");
  const hours = dialog.getByRole("textbox", { name: /^Response within \(hours\)/ });
  const before = await hours.inputValue();
  await hours.fill("0");
  await dialog.getByRole("button", { name: "Save targets" }).click();
  await expect(hours).toHaveAttribute("aria-invalid", "true");
  await hours.fill(before);
  await dialog.getByRole("button", { name: "Save targets" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(main).toContainText(/targets v\d+ saved — jobs created from .+ use them\./);
});
