// Group control (FR-C14, IR950): in a room with two ACs the owner chooses the ACs and a setting, reviews what each AC gets
// and sends it; every AC then shows its own result, and the failed ones can be reviewed again. The room is the mock
// fleet's, whose fans never change: without devices (the CI's stack) no AC answers, and the simulated ones refuse a fan speed.
import { test, expect } from "../../fixtures/test";
import { appears } from "../../fixtures/appears";
import { expectAccessible } from "../../fixtures/a11y";

test("one setting is sent to the chosen ACs of a room, each with its own result", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/customer/properties");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "My properties" })).toBeVisible();
  const room = main.getByRole("button", { name: /^Meeting room B/ });
  test.skip(!(await appears(room)), "this stack has no mock fleet");
  await room.click();
  await main.getByRole("button", { name: "Group control" }).click();

  // the selection: none, then every online AC; nothing can be sent before a setting is chosen
  const send = main.getByRole("button", { name: "Review & send" });
  await expect(send).toBeDisabled();
  await main.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(main.getByText("0 selected", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Select all online (2)" }).click();
  await expect(main.getByText("2 selected", { exact: true })).toBeVisible();

  await main.getByRole("group", { name: "Fan", exact: true }).getByRole("button", { name: "Low" }).click();
  await send.click();
  const review = page.getByRole("dialog", { name: "Send to 2 selected ACs in Meeting room B?" });
  await expect(review.getByRole("row")).toHaveCount(3); // the header and one row for each AC
  await expectAccessible(page, '[role="dialog"]');
  await review.getByRole("button", { name: "Send to 2 ACs" }).click();

  // a command without an answer expires after about half a minute
  const reason = /Failed.*(no device response|the AC refused it)/;
  await expect(main.getByRole("button", { name: /^Mock · / })).toHaveText([reason, reason], { timeout: 90_000 });
  await main.getByRole("button", { name: "Retry failed ACs" }).click();
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect(review).toHaveCount(0);
});
