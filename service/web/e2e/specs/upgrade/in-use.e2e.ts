// People keep working while the stack is upgraded (deploy/test/upgrade-test.sh, IR981): three of them are signed in and
// read a page and their notifications every two seconds, until the file E2E_UPGRADE_DONE appears. Every answer has to be
// the right one, also while the services are replaced, and nobody has to sign in again.
import { existsSync, writeFileSync } from "node:fs";
import { expect, test } from "../../fixtures/test";
import { APPS } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";
import { must } from "../../fixtures/must";

const DONE = process.env.E2E_UPGRADE_DONE ?? "";

test("people keep working while the stack is upgraded", async ({ browser }) => {
  test.setTimeout(90 * 60_000);
  const people = await Promise.all(APPS.filter((a) => !a.otp).map(async (app) => {
    const context = await browser.newContext({ baseURL: app.url });
    const page = await context.newPage();
    await signIn(page, app);
    return { app, page };
  }));
  writeFileSync(`${DONE}.ready`, "");
  const wrong: string[] = [];
  let answers = 0;
  while (!existsSync(DONE)) {
    await Promise.all(people.map(async ({ app, page }) => {
      const asked = [
        () => page.request.get(app.home, { maxRedirects: 0, timeout: 20_000 }),
        () => page.request.post("/bff/ops/notifications.list", { data: { limit: 1 }, headers: { origin: app.url }, timeout: 20_000 }),
      ];
      for (const ask of asked) {
        const status = await ask().then((r) => String(r.status()), (error: unknown) => String(error).split("\n", 1)[0]);
        answers += 1;
        if (status !== "200") wrong.push(`${new Date().toISOString()} ${app.id}: ${status ?? ""}`);
      }
    }));
    await must(people[0]).page.waitForTimeout(2000);
  }
  console.log(`${String(answers)} answers, ${String(wrong.length)} wrong`);
  expect(wrong).toEqual([]);
  for (const { app, page } of people) {
    await page.goto(app.home);
    await expect(page.locator("main h1").first()).toBeVisible();
  }
});
