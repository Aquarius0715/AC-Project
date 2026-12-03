// From the visit to the customer's answer (FR-T04, FR-T08, FR-T09 → FR-P05 → FR-C17; IR950): tech-external-a checks in on
// the seed's job and submits a complete report, contractor-a accepts it, which completes the job, and the customer
// confirms and rates it, changes the rating, and reports a problem, which HQ gets as a follow-up request. The last scenario
// of the suite by its name, because the seed's one job in its work window ends completed; a stack where it has already
// passed (or is completed) skips.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { APPS, type App } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";
import { expectAccessible } from "../../fixtures/a11y";
import { must } from "../../fixtures/must";

const JOB = "41de64d5-73e5-52a7-bdd1-7c6c2cf13cf6";
const CHECKLISTS = [/^Indoor/, /^Outdoor/, /^Electrical/];
const app = (id: App["id"]) => must(APPS.find((a) => a.id === id));
const opened: BrowserContext[] = [];
const open = async (browser: Browser, a: App, signedIn = true): Promise<Page> => {
  const context = await browser.newContext({ baseURL: a.url, viewport: { width: 1920, height: 1080 }, ...(signedIn && { storageState: a.state }) });
  opened.push(context);
  return context.newPage();
};

test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

test("a finished job is accepted, rated and followed up", async ({ browser }) => {
  test.setTimeout(240_000);
  const tech = await open(browser, app("technician"), false);
  await signIn(tech, app("technician"), "tech-external-a");
  await tech.goto(`/technician/jobs/${JOB}`);
  const work = tech.locator("main");
  const start = work.getByRole("button", { name: /^Start job/ });
  const results = work.getByRole("combobox", { name: /^Result of / });
  const ended = work.getByText(/assignment on this job has ended|work window ended|awaiting quality review/i).first();
  await expect(start.or(results.first()).or(ended).first()).toBeVisible();
  test.skip(await ended.isVisible(), "the seed job's work has ended on this stack");

  await test.step("the technician checks in, if the job is not started yet", async () => {
    if ((await start.count()) === 0) return;
    await start.first().click();
    const checkIn = tech.getByRole("dialog", { name: "Check in at site" });
    await checkIn.getByRole("button", { name: "Manual (reason)" }).click(); // the seed's sites have no map pin
    await checkIn.getByRole("textbox", { name: /^Reason/ }).fill("E2E: the seed's site has no map pin");
    await checkIn.getByRole("button", { name: "Check in & start" }).click();
    await expect(tech.getByText("Checked in — the job has started").first()).toBeVisible();
  });

  await test.step("gives every checklist item a result and submits the report", async () => {
    await expect(results.first()).toBeVisible({ timeout: 30_000 });
    for (const tab of CHECKLISTS) {
      await work.getByRole("tab", { name: tab }).click();
      await expect(results.first()).toBeVisible();
      const items = await results.all();
      for (const item of items) await item.selectOption("normal");
    }
    await work.getByRole("textbox", { name: /^Work performed/ }).fill("E2E scenario: filter cleaned, every check is normal.");
    await work.getByRole("combobox", { name: "Next action" }).selectOption("none");
    await work.getByRole("button", { name: "Submit report" }).click();
    await tech.getByRole("dialog", { name: /^Submit report v\d+\?$/ }).getByRole("button", { name: "Submit" }).click();
    await expect(work).toContainText("awaiting quality review", { timeout: 30_000 });
  });

  await test.step("the partner accepts it, which completes the job", async () => {
    const partner = await open(browser, app("partner"));
    await partner.goto(`/partner/jobs/${JOB}/review`);
    await partner.getByRole("button", { name: "Accept report" }).click();
    await expect(partner.getByRole("main")).toContainText("Accepted → completed");
  });

  const customer = await open(browser, app("customer"));
  const main = customer.getByRole("main");

  await test.step("the customer confirms and rates it; the stars are required", async () => {
    await customer.goto(`/customer/maintenance?jobId=${JOB}`);
    await main.getByRole("button", { name: "Confirm & rate" }).last().click();
    const rate = customer.getByRole("dialog", { name: /^Confirm & rate / });
    await expectAccessible(customer, '[role="dialog"]');
    await rate.getByRole("button", { name: "Confirm & submit" }).click();
    await expect(rate).toContainText("Choose 1–5 stars");
    await rate.getByRole("button", { name: "4 stars" }).click();
    await rate.getByRole("textbox").fill("E2E: quick and tidy.");
    await rate.getByRole("button", { name: "Confirm & submit" }).click();
    await expect(main).toContainText("Thanks — job confirmed and rated (4 of 5 stars).");
    await expect(main.getByRole("img", { name: "4 of 5 stars" })).toBeVisible();
  });

  await test.step("and changes the rating", async () => {
    await main.getByRole("button", { name: "Edit rating" }).click();
    const edit = customer.getByRole("dialog", { name: /^Edit rating / });
    await edit.getByRole("button", { name: "5 stars" }).click();
    await edit.getByRole("button", { name: "Save rating" }).click();
    await expect(main.getByRole("img", { name: "5 of 5 stars" })).toBeVisible();
  });

  await test.step("a reported problem becomes a follow-up under HQ review", async () => {
    await main.getByRole("button", { name: "Report a problem" }).click();
    const problem = customer.getByRole("dialog", { name: /^Report a problem — / });
    await problem.getByRole("button", { name: "Send report" }).click();
    await expect(problem).toContainText("Describe the problem (10–2000 characters)");
    await problem.getByRole("textbox", { name: /^Details/ }).fill("E2E: the water drips again after the visit.");
    await problem.getByRole("button", { name: "Send report" }).click();
    await customer.waitForURL((u) => ![null, JOB].includes(u.searchParams.get("jobId")));
    await expect(main).toContainText(/Problem reported — follow-up [\da-f]{8} is under HQ review\./);
  });
});
