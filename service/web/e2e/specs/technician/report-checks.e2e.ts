// The work report's checks (FR-T05, FR-T06, FR-T09, FR-T14, FR-T15, IR594): the outdoor and electrical items have their
// own tabs; the customer's sign-off refuses a missing signer, signature or reason in words and saves nothing; the
// workspace passes axe — its Next action controls are named — and a submit with empty checklist results is refused in words and takes focus to the first result to fix. The check-in
// before it refuses a missing location under Get my location and a manual one without its reason, and then focuses
// the job's title (IR621, IR825); Add part and
// Refrigerant refuse under the field to fix (IR625). Nothing is submitted. It needs tech-external-a inside the seed
// job's work window (the CI seed's clock); a dev stack whose clock has passed it skips. Checking in, when the job is
// not started yet, changes the job as report-autosave does.
import { test, expect } from "../../fixtures/test";
import { APPS } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";
import { expectAccessible } from "../../fixtures/a11y";
import { must } from "../../fixtures/must";

test.describe.configure({ timeout: 180_000 });

test("an incomplete report names its issues in words and focuses the first one", async ({ browser }) => {
  const app = must(APPS.find((a) => a.id === "technician"));
  const ctx = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  try {
    await signIn(page, app, "tech-external-a");
    await page.goto("/technician/jobs/41de64d5-73e5-52a7-bdd1-7c6c2cf13cf6");
    const main = page.locator("main");
    const start = main.getByRole("button", { name: /^Start job/ });
    const result = main.getByRole("combobox", { name: /^Result of / }).first();
    const ended = main.getByText(/assignment on this job has ended|work window ended/i).first();
    await expect(start.or(result).or(ended).first()).toBeVisible();
    test.skip(await ended.isVisible(), "the seed job's work window has passed on this stack");
    if (await start.count()) {
      await start.first().click();
      const checkIn = page.getByRole("dialog", { name: "Check in at site" });
      await expect(checkIn.getByLabel("Scanned unit QR")).not.toHaveValue("");
      // no location yet: the message sits under Get my location, which takes the focus (IR621, DEC-109 IR825)
      await checkIn.getByRole("button", { name: "Check in & start" }).click();
      await expect(checkIn.getByRole("button", { name: "Get my location" })).toBeFocused();
      await expect(checkIn).toContainText("Get your location first — or check in manually with a reason");
      // the seed's sites have no map pin, so the check-in is a manual one: its reason is required, and an empty one
      // takes the focus
      await checkIn.getByRole("button", { name: "Manual (reason)" }).click();
      const reason = checkIn.getByRole("textbox", { name: /^Reason/ });
      await checkIn.getByRole("button", { name: "Check in & start" }).click();
      await expect(reason).toBeFocused();
      await expect(checkIn).toContainText("A reason is required for a manual check-in (1–1000 characters)");
      await reason.fill("E2E: the seed's site has no map pin");
      await checkIn.getByRole("button", { name: "Check in & start" }).click();
      await expect(page.getByText("Checked in — the job has started").first()).toBeVisible();
      // the view mounts again for the new job version; the focus goes to the job's title, which now says so (IR621)
      await expect(page.getByRole("heading", { name: /— in progress$/ })).toBeFocused();
    }
    await expect(result).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page);
    // the outdoor and the electrical/control inspection have their own tabs and items (FR-T05, FR-T06)
    await main.getByRole("tab", { name: /^Outdoor/ }).click();
    for (const item of ["Condenser coil", "Compressor", "Refrigerant pipe"]) await expect(main.getByRole("combobox", { name: `Result of ${item}` })).toBeVisible();
    await main.getByRole("tab", { name: /^Electrical/ }).click();
    for (const item of ["Thermostat", "Capacitor", "Contactor"]) await expect(main.getByRole("combobox", { name: `Result of ${item}` })).toBeVisible();
    // the customer's sign-off names what is missing in words: a signer, then the signature or why there is none (FR-T15)
    await main.getByRole("button", { name: /^(Get signature|Sign again)$/ }).click();
    const sign = page.getByRole("dialog", { name: "Customer sign-off" });
    await sign.getByRole("button", { name: "Save sign-off" }).click();
    await expect(sign).toContainText("The signer's name is required");
    await sign.getByRole("textbox", { name: "Signer name" }).fill("E2E Customer");
    await sign.getByRole("button", { name: "Save sign-off" }).click();
    await expect(sign).toContainText("Ask the customer to sign in the box");
    await sign.getByRole("button", { name: "Customer not available" }).click();
    await sign.getByRole("button", { name: "Save sign-off" }).click();
    await expect(sign).toContainText("Say why the customer could not sign");
    await sign.getByRole("button", { name: "Cancel" }).click();
    await expect(sign).toHaveCount(0);
    // Add part and Refrigerant name the field to fix and focus it; Cancel adds nothing (IR625)
    await main.getByRole("tab", { name: /Parts & refrigerant/ }).click();
    await main.getByRole("button", { name: "Add part" }).click();
    const part = page.getByRole("dialog", { name: "Add part" });
    await part.getByRole("textbox", { name: /^Qty/ }).fill("0");
    await part.getByRole("button", { name: "Add", exact: true }).click();
    await expect(part.getByRole("textbox", { name: /^Part name/ })).toBeFocused();
    await expect(part.getByRole("textbox", { name: /^Qty/ })).toHaveAccessibleName(/Quantity must be 1–999/);
    await part.getByRole("button", { name: "Cancel" }).click();
    await main.getByRole("button", { name: "Refrigerant", exact: true }).click();
    const gas = page.getByRole("dialog", { name: "Refrigerant" });
    await gas.getByRole("button", { name: "Add", exact: true }).click();
    await expect(gas.getByRole("textbox", { name: /^Cylinder ID/ })).toBeFocused();
    await gas.getByRole("button", { name: "Cancel" }).click();
    // an item without a result, so that the submit is refused (the report is never sent)
    await result.selectOption({ value: "" });
    await main.getByRole("button", { name: "Submit report" }).click();
    await expect(main).toContainText(/Not submitted — \d+ issues?:/);
    await expect(main).not.toContainText("VALIDATION");
    await expect(page.locator(":focus")).toHaveAttribute("aria-label", /^Result of /);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
