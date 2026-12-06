// The look of the screens (IR982): a picture of each screen that needs no record, compared with the pictures of the newest
// E2E run on main (e2e.yml puts them in e2e/visual-before). A screen that looks different is no failure, since a change may
// be wanted: it is listed in the run's summary, and the run keeps the three pictures (before, now, the difference). The
// project runs before the other specs change the data, and signs in by itself.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "../../fixtures/test";
import { signIn } from "../../fixtures/auth";
import { routes } from "../../fixtures/screens";

/** The pixels that may differ: the minutes and a generated ID change from run to run (two runs of one version: up to 650). */
const MAY_DIFFER = 1000;
/** The screen that shows what the live devices measure just now. */
const LIVE = "/customer/air-quality";
/** Screens whose default period ends now: a past period, before the demo clock starts (fixture clock 09:00 Kuala Lumpur),
holds the mock fleet's history only. Ending now, the live minutes change the figures and the ranking's order (IR1035). */
const AT: ReadonlyMap<string, string> = new Map([["/admin/energy", "?from=2026-09-14T00:00&to=2026-09-14T08:00"]]);

test("the screens look as before", async ({ app, browser }, testInfo) => {
  test.setTimeout(15 * 60_000);
  const before = path.join(testInfo.project.testDir, "visual-before", app.id);
  const now = path.join(testInfo.project.testDir, "test-results/visual");
  const context = await browser.newContext({ baseURL: app.url, reducedMotion: "reduce", viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  await signIn(page, app);
  mkdirSync(path.join(now, app.id), { recursive: true });
  const rows: string[][] = []; // app, test, result, what was seen: as the other results.tsv files
  const screens = routes(app.id).map((r) => r.path).filter((p) => !p.includes("[") && p !== LIVE && (p.startsWith(app.home) || p.startsWith("/settings") || p.startsWith("/notifications")));
  expect(screens.length).toBeGreaterThan(3);
  for (const screen of screens) {
    await page.goto(screen + (AT.get(screen) ?? ""));
    await expect(page.locator("main").first()).toBeVisible();
    await expect(page.locator('[role="status"][aria-busy="true"]:visible')).toHaveCount(0, { timeout: 30_000 });
    const name = `${screen.slice(1).replaceAll("/", "-")}.png`;
    const picture = await page.screenshot({ animations: "disabled", caret: "hide" });
    writeFileSync(path.join(now, app.id, name), picture);
    const looks = `${screen} looks as before`;
    if (!existsSync(path.join(before, name))) {
      rows.push([app.id, looks, "Skipped", "no picture from before"]);
      continue;
    }
    try {
      expect(picture).toMatchSnapshot([app.id, name], { maxDiffPixels: MAY_DIFFER });
      rows.push([app.id, looks, "Passed", ""]);
    } catch (error) {
      rows.push([app.id, looks, "Failed", `looks different (${/\d+ pixels/.exec(String(error))?.[0] ?? "another size"}): changed on purpose, or broken?`]);
    }
  }
  await context.close();
  appendFileSync(path.join(now, "results.tsv"), rows.map((r) => `${r.join("\t")}\n`).join(""));
});
