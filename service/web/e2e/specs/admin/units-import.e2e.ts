// HQ's CSV import of units (FR-A18) and the warranty and coverage tab (FR-A19). The import wizard maps the file's
// columns by their names, refuses to validate without the required fields, and its preview marks a row of an unknown
// model as an error and offers to import only the valid row. Nothing is imported: the preview is kept by the server for
// 30 minutes and then purged. The coverage tab filters its units by coverage, and a unit without a contract links its
// renewal offer to the contracts page of that customer and unit.
import { test, expect } from "../../fixtures/test";
import { appears } from "../../fixtures/appears";
import { expectAccessible } from "../../fixtures/a11y";

const csv = (rows: string[]) => Buffer.from(`${rows.join("\n")}\n`);

test("the import preview marks the row of an unknown model and imports nothing", async ({ page }) => {
  await page.goto("/admin/units");
  await page.getByRole("main").getByRole("button", { name: "Import CSV" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Import units from CSV · 1 / 2");
  await dialog.getByRole("button", { name: "Validate" }).click();
  await expect(dialog).toContainText("Choose a CSV file");

  const site = `E2E import ${String(Date.now())}`;
  await dialog.getByLabel("CSV file").setInputFiles({
    name: "units.csv",
    mimeType: "text/csv",
    buffer: csv(["property,unit_name,model_code", `${site},E2E AC 1,SPL-100`, `${site},E2E AC 2,NO-SUCH-MODEL`]),
  });
  await expect(dialog.getByLabel("Column for Model (model register)")).toHaveValue("model_code");
  await expectAccessible(page, '[role="dialog"]');
  await dialog.getByRole("button", { name: "Validate" }).click();

  await expect(dialog).toContainText("Import units from CSV · 2 / 2 — preview");
  // the valid row has no install date or warranty end, which the preview warns about: it can still be imported
  await expect(dialog).toContainText("0 ready");
  await expect(dialog).toContainText("1 warning");
  await expect(dialog).toContainText("1 error");
  await expect(dialog.getByRole("button", { name: "Import 1 valid row" })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Download error report" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog).toContainText("Import units from CSV · 1 / 2");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(site);
});

test("the coverage tab filters by coverage and offers a renewal for a unit without a contract", async ({ page }) => {
  await page.goto("/admin/units");
  await page.getByRole("tab", { name: /Warranty & coverage/ }).click();
  await expect(page).toHaveURL(/tab=warranty/);
  const main = page.getByRole("main");
  await expect(main).toContainText("Units by coverage end");
  await expect(main).toContainText("Out of warranty, no contract");
  await expectAccessible(page);

  await main.getByLabel("Coverage", { exact: true }).selectOption("no_coverage");
  const offers = main.getByRole("link", { name: "Renewal offer" });
  const contracts = main.getByRole("link", { name: "Open contract" });
  await expect(contracts).toHaveCount(0);
  test.skip(!(await appears(offers)), "no unit of the seed is out of warranty without a contract");
  await offers.first().click();
  await expect(page).toHaveURL(/\/admin\/billing\/contracts\?customerId=[^&]+&unitId=/);
});
