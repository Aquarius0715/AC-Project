// The technician's addresses that lead elsewhere (E2E screen coverage, IR932): Sidebar › Assigned jobs is
// /technician?tab=all (SCR-T01), and /technician/jobs goes there.
import { test, expect } from "../../fixtures/test";

test("the jobs address opens all assigned jobs", async ({ page }) => {
  await page.goto("/technician/jobs");
  await expect(page).toHaveURL((url) => url.pathname === "/technician" && url.searchParams.get("tab") === "all");
  await expect(page.locator("main")).toBeVisible();
});
