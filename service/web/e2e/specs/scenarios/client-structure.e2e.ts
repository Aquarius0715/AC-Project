// A customer owner keeps its own structure (FR-C02; DEC-113, IR929): the owner of customer-a adds a property, a floor in
// it, a room on the floor and an aircon in the room (model from HQ's register); the room cannot be removed while the
// aircon is in it; Request installation opens the new request at the room; then everything is removed from the inside
// out and the property leaves the tree. A run leaves nothing behind (the property and spaces are archived).
import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { expectAccessible } from "../../fixtures/a11y";
import { APPS } from "../../fixtures/apps";
import { must } from "../../fixtures/must";

const customer = must(APPS.find((a) => a.id === "customer"));
test.use({ baseURL: customer.url, storageState: customer.state, viewport: { width: 1920, height: 1080 } });

/** The tree row of a location: the first button whose name holds the location's (its Rename button follows it). */
const treeRow = (page: Page, name: string) => page.getByRole("button", { name }).first();

/** Waits until the tree marks the location and its panel replaced the previous one (the old one stays, busy, meanwhile). */
async function selected(page: Page, name: string) {
  await expect(treeRow(page, name)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rename", exact: true })).toBeVisible();
}

/** Fills and sends one of the structure dialogs, then waits for it to close. */
async function addIn(page: Page, button: string, fill: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.getByRole("button", { name: button }).first().click();
  const dialog = page.getByRole("dialog");
  await expectAccessible(page, '[role="dialog"]');
  await fill(dialog);
  await dialog.getByRole("button", { name: button }).click();
  await expect(dialog).toBeHidden();
}

/** Removes the selected location or the named aircon after the confirmation. */
async function remove(page: Page, button: string, name: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`Remove ${name}?`);
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText(`“${name}” removed`).first()).toBeVisible();
}

test("the owner adds a property with a floor, a room and an aircon, then removes them", async ({ page }) => {
  test.setTimeout(180_000);
  const villa = `E2E Villa ${String(Date.now())}`;
  await page.goto("/customer/properties");
  await expect(page.getByText("My properties").first()).toBeVisible();

  await test.step("add the property, a floor and a room", async () => {
    await addIn(page, "Add property", async (d) => {
      await d.getByLabel(/^Name/).fill(villa);
      await d.getByLabel(/^Address/).fill("Jl. Melati 3");
    });
    await selected(page, villa);
    await addIn(page, "Add location", async (d) => { await d.getByLabel(/^Name/).fill("1F"); });
    await selected(page, "1F");
    await addIn(page, "Add location", async (d) => {
      await expect(d.getByLabel(/^Type/)).toHaveValue("room");
      await d.getByLabel(/^Name/).fill("Study");
    });
    await selected(page, "Study");
  });

  await test.step("add an aircon in the room; the room then stays", async () => {
    await addIn(page, "Add aircon", async (d) => {
      await d.getByLabel(/^Name/).fill("Study AC");
      const model = must(await d.getByLabel(/^Model/).locator("option").nth(1).getAttribute("value"));
      await d.getByLabel(/^Model/).selectOption(model);
    });
    await expect(page.getByRole("link", { name: /Study AC/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeDisabled();
    await expect(page.getByText("Remove the rooms and aircons in it first to remove it.")).toBeVisible();
  });

  await test.step("Request installation opens the new request at the room", async () => {
    await page.getByRole("link", { name: "Request installation" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel(/^Property/).locator("option:checked")).toHaveText(villa);
    await expect(dialog.getByLabel(/^Space/).locator("option:checked")).toHaveText("1F › Study");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.goBack();
    await selected(page, "Study");
  });

  await test.step("remove the aircon, the room, the floor and the property", async () => {
    await remove(page, "Remove Study AC", "Study AC");
    await expect(page.getByRole("link", { name: /Study AC/ })).toHaveCount(0);
    await remove(page, "Remove", "Study");
    await selected(page, "1F");
    await remove(page, "Remove", "1F");
    await selected(page, villa);
    await remove(page, "Remove", villa);
    await expect(page.getByRole("button", { name: villa })).toHaveCount(0);
  });
});
