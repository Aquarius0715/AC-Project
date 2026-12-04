// The work report on a bad connection (IR985): when a save's answer is lost, the technician's later edits are still saved.
// It runs after report-autosave, which checks in to the job; a job not checked in yet is started here.
import { test, expect } from "../../fixtures/test";
import { APPS } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";
import { must } from "../../fixtures/must";

test.describe.configure({ timeout: 180_000 });

test("edits after a save whose answer was lost are saved", async ({ browser }) => {
  const app = must(APPS.find((a) => a.id === "technician"));
  const ctx = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] }, viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  try {
    await signIn(page, app, "tech-external-a");
    await page.goto("/technician/jobs/41de64d5-73e5-52a7-bdd1-7c6c2cf13cf6");
    const main = page.locator("main");
    const start = main.getByRole("button", { name: /^Start job/ });
    await expect(start.or(main.locator("select").first()).first()).toBeVisible();
    if (await start.count()) {
      await start.first().click();
      const checkIn = page.getByRole("dialog", { name: "Check in at site" });
      await checkIn.getByRole("button", { name: "Manual (reason)" }).click();
      await checkIn.getByRole("textbox", { name: /^Reason/ }).fill("E2E: the seed's site has no map pin");
      await checkIn.getByRole("button", { name: "Check in & start" }).click();
      await expect(page.getByText("Checked in — the job has started").first()).toBeVisible();
    }
    const second = main.locator("select").nth(1), third = main.locator("select").nth(2);
    await expect(third).toBeVisible({ timeout: 30_000 });
    let lost = 0;
    await page.route("**/technician/jobs/**", async (route) => {
      if (route.request().method() !== "POST" || lost > 0) { await route.fallback(); return; }
      lost += 1;
      await route.fetch(); // saved, but the technician's device does not hear of it
      await route.abort("connectionreset");
    });
    await second.selectOption({ label: "Normal" });
    await main.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/service is unavailable/).first()).toBeVisible();
    expect(lost).toBe(1);
    await third.selectOption({ label: "Normal" });
    await main.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved").first()).toBeVisible();
    await expect(main.getByText("Unsaved changes")).toHaveCount(0);
    await page.reload();
    await expect(second.locator("option:checked")).toHaveText("Normal", { timeout: 30_000 });
    await expect(third.locator("option:checked")).toHaveText("Normal");
  } finally {
    await ctx.close();
  }
});
