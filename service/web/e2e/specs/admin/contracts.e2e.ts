// HQ contracts (FR-A07, FR-X04, FR-X06, DD-A07, SCR-A07, Figma Admin 106:4, IR322): the scope with its contract count, the plan tabs
// with their counts, the eligibility of each row, and the editor of the seed's RTO contract — its customer & units,
// plan and eligibility sections, and Save disabled while its restriction is active (SR19), without a link to that
// restriction for hq-operator (no restriction.* permission). The seed has two contracts of Demo Customer A: RTO
// (eligible, demo-v1, restricted) and General. The last test saves the General contract's price and puts it back.
import { choose } from "../../fixtures/select";
import { test, expect } from "../../fixtures/test";

test("the contract scope, plan counts, eligibility and the restricted contract's editor", async ({ page }) => {
  await page.goto("/admin/billing/contracts");
  const main = page.getByRole("main");
  await expect(main).toContainText("2 contracts in scope");
  for (const [name, n] of [["All", 2], ["RTO", 1], ["General", 1], ["Energy", 0], ["Environment", 0]] as const) await expect(main.getByRole("tab", { name: new RegExp(String.raw`^${name}\s*${n}$`) })).toBeVisible();
  const list = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Contracts", exact: true }) });
  const rto = list.locator("button[aria-pressed]").filter({ hasText: "RTO" });
  await expect(rto).toContainText("Eligible · demo-v1 · restriction active");
  await expect(list.locator("button[aria-pressed]").filter({ hasText: "General" })).toContainText("Not restriction eligible");

  // the RTO contract: its sections, and Save disabled while the restriction is active
  await rto.click();
  await page.waitForURL(/contractId=[0-9a-f-]{36}/);
  for (const name of ["Customer & units", "Plan", "Restriction eligibility"]) await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(main).toContainText("1 active restriction");
  await expect(main).toContainText("Save is disabled:");
  await expect(main.getByRole("button", { name: "Save as version 2" })).toBeDisabled();
  // hq-operator has no restriction.* permission: the banner has no link to the restriction
  await expect(main.getByRole("link", { name: "Open restriction" })).toHaveCount(0);

  // a scope without contracts
  await choose(main.getByRole("combobox", { name: "Customer" }).first(), "Demo Customer B");
  await page.waitForURL(/customerId=[0-9a-f-]{36}/);
  await expect(main).toContainText("0 contracts in scope");
  await expect(main.getByRole("heading", { name: "No contracts" })).toBeVisible();
});

test("a contract's new price is saved as its next version", async ({ page }) => {
  await page.goto("/admin/billing/contracts");
  const main = page.getByRole("main");
  await main.locator("button[aria-pressed]").filter({ hasText: "General" }).click();
  await page.waitForURL(/contractId=[0-9a-f-]{36}/);
  const price = main.getByRole("spinbutton", { name: /^Price/ });
  const save = main.getByRole("button", { name: /^Save as version \d+$/ });
  const next = async () => {
    const label = await save.innerText();
    return Number(label.replaceAll(/\D/g, ""));
  };
  const version = await next();
  const before = await price.inputValue();

  // a negative price is refused, then a new one is saved and put back
  await price.fill("-1");
  await save.click();
  await expect(price).toHaveAttribute("aria-invalid", "true");
  await price.fill("61.50");
  await save.click();
  await expect(page.getByText(`Saved as version ${String(version)}`).first()).toBeVisible();
  await expect.poll(next).toBe(version + 1);
  await page.reload();
  await expect(price).toHaveValue("61.50");
  await price.fill(before);
  await save.click();
  await expect(page.getByText(`Saved as version ${String(version + 1)}`).first()).toBeVisible();
  await page.reload();
  await expect(price).toHaveValue(before);
});
