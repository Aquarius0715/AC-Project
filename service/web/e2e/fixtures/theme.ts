import { expect, type Page } from "@playwright/test";

export async function expectInter(page: Page): Promise<void> {
  await expect(page.locator("body")).toHaveCSS("font-family", /^"?Inter"?,/);
  const loaded = await page.evaluate(async () => {
    const faces = await Promise.all([400, 500, 600, 700, 800].map((weight) => document.fonts.load(`${String(weight)} 14px Inter`, "AC Project")));
    return faces.every((matches) => matches.some((face) => face.family.replaceAll('"', "") === "Inter" && face.status === "loaded"));
  });
  expect(loaded).toBe(true);
}
