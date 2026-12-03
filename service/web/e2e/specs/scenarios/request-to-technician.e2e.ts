// Across the four apps (FR-C09 → FR-A06 → FR-P02 / FR-P03 / FR-P04 → FR-T01 / FR-T08; IR113, IR124, IR225–IR232, IR280): a
// customer's request is offered by HQ to contractor-a at the customer's first preferred time; the partner accepts it,
// gives it to tech-external-a and opens the unit's diagnosis view; the technician accepts the assignment (受領), after
// which the partner sees it accepted and the customer the technician's name. HQ cancels it with a reason at the end,
// so a run leaves one cancelled job. Starting the work needs the visit window, which only a jump of the
// never-returning demo clock would reach, so the scenario stops here. The seed keeps tech-external-a on its own job
// until 20 Sept (KL), so a visit before that would find them busy: the preferred times move after it (IR316).
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { APPS, type App } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";
import { must } from "../../fixtures/must";

const app = (id: App["id"]) => must(APPS.find((a) => a.id === id));
// every context the test opens, closed after it whether it passed or failed
const opened: BrowserContext[] = [];
const open = async (browser: Browser, a: App, signedIn = true): Promise<Page> => {
  const context = await browser.newContext({ baseURL: a.url, viewport: { width: 1920, height: 1080 }, ...(signedIn && { storageState: a.state }) });
  opened.push(context);
  return context.newPage();
};

test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});

test("a customer request reaches the partner's technician", async ({ browser }) => {
  test.setTimeout(240_000);
  const customer = await open(browser, app("customer"));
  const admin = await open(browser, app("admin"));
  let jobId = "";
  let unitName = "";
  try {
    await test.step("the customer asks for a visit", async () => {
      await customer.goto("/customer/maintenance");
      await customer.getByRole("button", { name: "New maintenance request" }).click();
      const dialog = customer.getByRole("dialog");
      await dialog.getByLabel(/Symptoms/).fill("E2E scenario: water drips from the indoor unit.");
      await dialog.getByLabel(/Contact window/).fill("Weekdays 09:00-18:00");
      await dialog.getByRole("combobox", { name: "Unit", exact: true }).selectOption({ index: 1 }); // no AC is preselected
      const selected = await dialog.getByRole("combobox", { name: "Unit", exact: true }).evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.text ?? "");
      unitName = selected.split(" · ", 1)[0] ?? "";
      expect(unitName).not.toBe("");
      if (Date.parse(await dialog.getByLabel("Date 1", { exact: true }).inputValue()) <= Date.parse("2026-09-20")) {
        for (const [n, date] of [[1, "2026-09-21"], [2, "2026-09-22"], [3, "2026-09-23"]] as const) await dialog.getByLabel(`Date ${String(n)}`, { exact: true }).fill(date);
      }
      await dialog.getByRole("button", { name: "Submit request" }).click();
      await customer.waitForURL(/jobId=/);
      jobId = new URL(customer.url()).searchParams.get("jobId") ?? "";
      expect(jobId).toMatch(/^[0-9a-f-]{36}$/);
    });

    await test.step("HQ offers all the preferred times to contractor-a", async () => {
      await admin.goto(`/admin/jobs?jobId=${jobId}`);
      await admin.getByRole("button", { name: "Use this time" }).first().click();
      const dialog = admin.getByRole("dialog");
      await dialog.getByRole("button", { name: "Offer to contractor" }).click();
      const org = dialog.getByLabel("Contractor organization");
      await org.selectOption((await org.locator("option", { hasText: /Contractor A/ }).first().getAttribute("value")));
      await dialog.getByRole("button", { name: "Send offer" }).click();
      await expect(admin.getByText(/pick one of these times when they assign a technician/)).toBeVisible();
    });

    const partner = await open(browser, app("partner"));

    await test.step("the partner accepts the offer", async () => {
      await partner.goto(`/partner/jobs/${jobId}`);
      await expect(partner.getByRole("main")).toContainText("Offer from HQ");
      await partner.getByRole("button", { name: "Accept job" }).click();
      await expect(partner.getByText("Acceptance does not assign a technician")).toBeVisible();
    });

    await test.step("and picks the second time and gives it to tech-external-a", async () => {
      await partner.goto(`/partner/schedule?jobId=${jobId}`);
      // the offer carries the three times the customer agreed (IR636); the partner settles one
      const times = partner.getByRole("radiogroup", { name: "Visit time" }).getByRole("radio");
      await expect(times).toHaveCount(3);
      await times.nth(1).click();
      await partner.waitForURL(/slot=1/);
      await expect(times.nth(1)).toHaveAttribute("aria-checked", "true");
      await partner.getByRole("radiogroup", { name: "Technician" }).getByRole("radio", { name: /tech-external-a/ }).click();
      await partner.getByRole("button", { name: "Confirm assignment" }).click();
      await expect(partner.getByText("Technician assigned — waiting for acceptance")).toBeVisible();
    });

    await test.step("the partner opens the unit — diagnosis only (FR-P04, IR280)", async () => {
      await partner.goto(`/partner/jobs/${jobId}`);
      await partner.getByRole("link", { name: "Open unit", exact: true }).first().click();
      await partner.waitForURL(/\/partner\/units\/[^/?]+\?jobId=/);
      const main = partner.getByRole("main");
      for (const name of ["Unit register", "Job context", "Alert evidence", "Readings (diagnosis only)"]) await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(main).toContainText(`Diagnosis-scoped view for ${jobId.slice(0, 8)}`);
      await expect(main).toContainText("Read-only — no remote-control actions available to contractors.");
      await expect(main.getByRole("button", { name: /power|temperature/i })).toHaveCount(0); // no control
    });

    await test.step("tech-external-a accepts the assignment", async () => {
      const tech = await open(browser, app("technician"), false);
      await signIn(tech, app("technician"), "tech-external-a");
      await expect(tech.locator(`main a[href="/technician/jobs/${jobId}"]`).first()).toBeVisible();
      await tech.locator(`main a[href="/technician/jobs/${jobId}"]`).first().click();
      await expect(tech.getByRole("main")).not.toContainText("This page isn’t available");
      // before the work window the unit itself is not open, yet the page names it, and the banner names the visit once (IR570)
      await expect(tech.getByRole("main")).toContainText(`${jobId.slice(0, 8)} · ${unitName} — assigned`);
      await expect(tech.getByRole("main")).not.toContainText("New assignment for Starts");
      await tech.getByRole("button", { name: "Accept assignment" }).click();
      await expect(tech.getByText("Assignment accepted").first()).toBeVisible();
      await expect(tech.getByRole("button", { name: "Accept assignment" })).toHaveCount(0);
    });

    await test.step("the partner and the customer see it accepted", async () => {
      await partner.goto(`/partner/schedule?jobId=${jobId}`);
      await expect(partner.getByRole("main")).toContainText("The current technician accepted the assignment");
      await customer.goto(`/customer/maintenance?jobId=${jobId}`);
      await expect(customer.getByRole("main")).toContainText("tech-external-a");
      // the client reads the booked visit as Scheduled, the word of its tab, not HQ's Assigned (IR574)
      await expect(customer.getByRole("main").getByText("Scheduled", { exact: true }).first()).toBeVisible();
      await expect(customer.getByRole("main").getByText("Assigned", { exact: true })).toHaveCount(0);
    });

    await test.step("the partner moves the visit to another agreed time, which the technician accepts anew (IR636)", async () => {
      await partner.goto(`/partner/schedule?jobId=${jobId}`);
      await partner.getByRole("button", { name: "Confirm reassignment" }).click();
      await expect(partner.getByText("Choose another technician or another time")).toBeVisible(); // nothing changed yet
      const times = partner.getByRole("radiogroup", { name: "Visit time" }).getByRole("radio");
      await times.nth(2).click();
      await partner.waitForURL(/slot=2/);
      await partner.getByLabel(/Reason \(optional/).fill("E2E scenario: the third time suits the building.");
      await partner.getByRole("button", { name: "Confirm reassignment" }).click();
      await expect(partner.getByText(/^Changed to tech-external-a for /)).toBeVisible();
      await partner.goto(`/partner/schedule?jobId=${jobId}`);
      await expect(partner.getByRole("main")).toContainText("Waiting for the current technician to accept the assignment.");
    });
  } finally {
    if (jobId) {
      await admin.goto(`/admin/jobs?jobId=${jobId}`);
      await admin.getByRole("button", { name: "Cancel…" }).click();
      await admin.getByLabel(/Reason · required/).fill("E2E scenario finished.");
      await admin.getByRole("button", { name: "Confirm" }).click();
      await expect(admin.getByText("Job cancelled.").first()).toBeVisible();
    }
  }
});
