// A client asks HQ about an invoice (FR-C12, AT-C12-R01): an empty message is refused, and the sent one is listed on the invoice. A
// run leaves one inquiry.
import { test, expect } from "../../fixtures/test";

test("an inquiry about an invoice is sent to HQ and listed", async ({ page }) => {
  await page.goto("/customer/payments");
  const main = page.getByRole("main");
  await main.locator("a[href^='/customer/payments/']").first().click();
  await page.waitForURL(/\/customer\/payments\/[0-9a-f-]{36}/);
  await page.goto(`${new URL(page.url()).pathname}?tab=inquiry`);
  const send = main.getByRole("button", { name: "Send inquiry" }).first();
  await send.click();
  await expect(main).toContainText("1–2000 characters");
  const message = `E2E inquiry ${String(Date.now())}`;
  await main.getByRole("textbox", { name: /^Your message/ }).first().fill(message);
  await send.click();
  await expect(page.getByText("Inquiry sent to HQ").first()).toBeVisible();
  await expect(main.getByText(message)).toBeVisible();
});
