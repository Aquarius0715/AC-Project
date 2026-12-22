// Customer automations (FR-C04, FR-C05, IR214, IR264): a new schedule previews its next runs — start and end in the
// rule's time zone (the end once read as "0 MYT", R257) — is saved switched off (saving sends no command). Switched on,
// the overview names its next run (automations.nextRuns, IR312); then it is deleted. A schedule left behind by a failed
// run is deleted in afterEach. The editor shows each action's Setting and Value under their own labels and passes the
// accessibility check (NFR-01).
import { choose } from "../../fixtures/select";
import { test, expect } from "../../fixtures/test";
import { expectAccessible } from "../../fixtures/a11y";
import type { Page } from "@playwright/test";

let leftover: string | null = null;

async function remove(page: Page, name: string) {
  await page.goto("/customer/automations");
  const card = page.locator('section, [data-slot="card"]', { hasText: name });
  if (!(await card.count())) return;
  await card.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click(); // the menu opens over the page
  await page.getByRole("dialog").getByRole("button", { name: "Delete automation" }).click();
  await expect(page.getByText("Automation deleted").first()).toBeVisible();
}

test.afterEach(async ({ page }) => {
  if (leftover) await remove(page, leftover);
  leftover = null;
});

test("a schedule previews its next runs, is saved off and deleted", async ({ page, app }) => {
  test.skip(app.id !== "customer", "client only");
  await page.goto("/customer/automations");
  await page.getByRole("button", { name: "Create automation" }).first().click();
  await page.waitForURL(/automationId=new/);
  const name = `E2E schedule ${String(Date.now())}`;
  await page.getByLabel("Name").fill(name);
  await choose(page.getByRole("combobox", { name: /^Target AC/ }), /./); // no AC is preselected (UI/UX loop R10)
  // the default schedule (weekdays 18:00 → 22:00) in the Preferences zone: each run with its end time
  const runs = page.getByText("Next runs", { exact: true }).locator("..");
  await expect(runs).toContainText(/\d{2}:\d{2} MYT · 22:00 MYT/);
  await expect(page.getByText("Off on save")).toBeVisible();
  // the action in two parts: the setting on the left, its value on the right (a list for temperature, buttons otherwise)
  const start = page.getByRole("combobox", { name: /^Start action .* — setting$/ });
  await start.selectOption({ label: "Temperature" });
  const startValue = page.getByRole("combobox", { name: /^Start action .* — value$/ });
  await expect(startValue).toHaveValue("temp:24");
  await startValue.selectOption({ label: "22°C" });
  await page.getByRole("combobox", { name: /^End action .* — setting$/ }).selectOption({ label: "Power" });
  await page.getByRole("button", { name: "OFF", exact: true }).click();
  await expect(page.getByRole("button", { name: "OFF", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const box of [page.locator("section", { has: start }), page.locator("section", { hasText: "required" })]) {
    await expect(box.getByText("Setting", { exact: true })).toBeVisible();
    await expect(box.getByText("Value", { exact: true })).toBeVisible();
  }
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save automation" }).click();
  leftover = name;
  await expect(page.getByText("Automation saved").first()).toBeVisible();
  const card = page.locator('section, [data-slot="card"]', { hasText: name });
  await expect(card).toContainText("Weekdays at 18:00 (Asia/Kuala_Lumpur)");
  await expect(card.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  // switched on (the next run is 18:00, so nothing is sent now), the overview shows when it runs next
  await card.getByRole("switch").click();
  await expect(card.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  await page.goto("/customer");
  await expect(page.locator('section, [data-slot="card"]', { hasText: name })).toContainText(/Next run: .* · /);
  await remove(page, name);
  leftover = null;
  await expect(page.locator('section, [data-slot="card"]', { hasText: name })).toHaveCount(0);
});
