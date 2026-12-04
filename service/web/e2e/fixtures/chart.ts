import { expect, type Locator, type Page } from "@playwright/test";

/**
Moves the pointer over a chart until its tooltip has the text, and returns the tooltip's text.

The readings are averages over time and a gap shows nothing. The E2E stack may hold only the current hour's reading: a
value between two gaps is drawn as a dot, at the right end, and the pointer goes to the last dot (IR730; a step left
from the chart's edge missed it by a few pixels). With no dot it moves left from there.
*/
export async function tooltipOf(page: Page, chart: Locator, text: RegExp): Promise<string> {
  await expect(chart).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (!box) return "";
  const dot = chart.locator(".recharts-line-dots circle").last();
  const at = (await dot.count()) > 0 ? await dot.boundingBox() : null;
  const start = at ? at.x + at.width / 2 : box.x + box.width - 8;
  let tooltip = "";
  for (let k = 0; k <= 12 && !text.test(tooltip); k++) {
    await page.mouse.move(start - k * (box.width / 13), at ? at.y + at.height / 2 : box.y + box.height / 2);
    tooltip = (await chart.locator(".recharts-tooltip-wrapper").first().textContent()) ?? "";
  }
  return tooltip;
}
