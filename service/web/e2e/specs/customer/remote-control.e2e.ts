// The customer's remote control up to its confirmation (FR-C03, IR933): on an online AC the setpoint steps, the mode
// and the fan speed make a change to review, and Review & send asks to confirm the command; the power switch asks on
// its own. Both confirmations are cancelled, so nothing reaches the AC. Pin to Overview is pressed twice (it is kept in
// this browser only), and Attach policy opens its dialog and is cancelled.
import { test, expect } from "../../fixtures/test";
import { expectAccessible } from "../../fixtures/a11y";
import { must } from "../../fixtures/must";

test("the setpoint, mode and fan are reviewed and the power is confirmed before anything is sent", async ({ page }) => {
  await page.goto("/customer");
  const main = page.getByRole("main");
  const link = main.locator('a[href^="/customer/units/"]').filter({ hasText: "Living room AC" }).first();
  await page.goto(must(await link.getAttribute("href")));
  await expect(main.getByRole("heading", { name: "REMOTE CONTROL" })).toBeVisible();
  test.skip(await main.getByText("Controls disabled while offline").isVisible(), "Living room AC is offline on this stack");

  const raise = main.getByRole("button", { name: "Raise the temperature" });
  const lower = main.getByRole("button", { name: "Lower the temperature" });
  if (await raise.isEnabled()) await raise.click();
  else await lower.click();
  await main.getByRole("button", { name: "Dry", exact: true }).click();
  await main.getByRole("button", { name: "High", exact: true }).click();
  await expect(main).toContainText(/\d+ changes?:/);
  await main.getByRole("button", { name: "Review & send" }).click();
  const confirm = page.getByRole("dialog", { name: "Confirm command" });
  await expect(confirm).toBeVisible();
  await expectAccessible(page, '[role="dialog"]');
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);

  const power = main.getByRole("switch", { name: "Power" });
  if (await power.isEnabled()) {
    await power.click();
    const ask = page.getByRole("dialog", { name: /^Turn this AC (on|off)\?$/ });
    await expect(ask).toContainText("The result shows after the device acknowledges.");
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(ask).toHaveCount(0);
  }

  const pin = main.getByRole("button", { name: /^(Pin to Overview|Pinned to Overview)$/ });
  const pressed = await pin.getAttribute("aria-pressed");
  await pin.click();
  await expect(pin).not.toHaveAttribute("aria-pressed", must(pressed));
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", must(pressed));

  await main.getByRole("button", { name: "Attach policy" }).click();
  const attach = page.getByRole("dialog", { name: /^Attach a policy to / });
  await expect(attach).toContainText("The default policy is always attached.");
  await attach.getByRole("button", { name: "Cancel" }).click();
  await expect(attach).toHaveCount(0);
});
