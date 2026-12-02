// The quality review of a delegated job (FR-P05, SCR-P05; E2E screen coverage, IR931): it opens for every job of the
// company's list, with the report to accept or return once the technician submitted it, else saying what the job
// waits for; a job outside the company's delegation is not found. Nothing is accepted or returned.
import { test, expect } from "../../fixtures/test";
import { must } from "../../fixtures/must";

test("a delegated job's quality review opens, and one outside the delegation is not found", async ({ page }) => {
  const main = page.locator("main");
  await page.goto("/partner/jobs");
  await expect(main.getByRole("heading", { name: /^Jobs — your company only · \d+ this week$/ })).toBeVisible();
  const jobs = await main.locator("a[href^='/partner/jobs/']").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  const job = jobs.map((h) => /^\/partner\/jobs\/([\da-f-]{36})/.exec(h)?.[1]).find(Boolean); // its offer, detail or review
  test.skip(!job, "the company has no job in its list"); // the seed delegates jobs to contractor-a
  await page.goto(`/partner/jobs/${must(job)}/review`);
  await expect(main).toContainText("· Quality review");
  await expect(main.getByRole("heading", { name: /^(Quality review|No report to review)$/ }).first()).toBeVisible();
  await expect(main.getByRole("link", { name: "Jobs", exact: true })).toHaveAttribute("href", "/partner/jobs");

  await page.goto("/partner/jobs/00000000-0000-4000-8000-000000000000/review");
  await expect(page.getByText("This page isn’t available")).toBeVisible();
});
