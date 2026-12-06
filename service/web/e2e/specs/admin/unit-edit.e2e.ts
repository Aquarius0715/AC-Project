// HQ edits a unit (FR-A02, DD-A02): a new warranty end is saved and put back. Lobby AC is the seed's.
import { test, expect } from "../../fixtures/test";

const CUSTOMER_A = "d67d153b-fa85-57be-aa40-c8aa09e3d02c"; // the customer record of Demo Customer A
const LOBBY_AC = "55ce3ac7-a38b-54f3-84d0-f2e9932adf81";

test("a unit's warranty end is saved", async ({ page }) => {
  await page.goto(`/admin/units?customerId=${CUSTOMER_A}&unitId=${LOBBY_AC}`);
  const main = page.getByRole("main");
  const warranty = main.getByLabel(/^Warranty end/);
  const before = await warranty.inputValue();
  for (const day of ["2031-12-31", before]) {
    // the unit's form hydrates after the shell (data-hydrated): React then takes a date filled just before as the field's
    // own value, and the same date filled again is no change to it (WebKit, IR1013, IR1034). Emptied first, the field
    // reaches the form either way; filled again until the form counts the change
    await expect(async () => {
      await warranty.fill("");
      await warranty.fill(day);
      await expect(main).toContainText("1 unsaved change", { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await main.getByRole("button", { name: "Save changes" }).click();
    await expect(main).toContainText("No unsaved changes");
    await page.reload();
    await expect(warranty).toHaveValue(day);
  }
});
