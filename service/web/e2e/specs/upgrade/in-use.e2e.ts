// People keep working while the stack is upgraded (deploy/test/upgrade-test.sh, IR981): three of them are signed in and
// read a page and their notifications every two seconds, until the file e2e/.upgrade-done appears. Every answer has to be
// the right one, also while the services are replaced, and nobody has to sign in again.
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { expect, test } from "../../fixtures/test";
import { APPS } from "../../fixtures/apps";
import { signIn } from "../../fixtures/auth";

test("people keep working while the stack is upgraded", async ({ browser }, testInfo) => {
  test.setTimeout(90 * 60_000);
  const done = path.join(testInfo.project.testDir, ".upgrade-done");
  const people = await Promise.all(APPS.filter((a) => !a.otp).map(async (app) => {
    const context = await browser.newContext({ baseURL: app.url });
    const page = await context.newPage();
    await signIn(page, app);
    return { app, page };
  }));
  writeFileSync(`${done}.ready`, "");
  const wrong: string[] = [];
  let answers = 0;
  while (!existsSync(done)) {
    await Promise.all(people.map(async ({ app, page }) => {
      const asked = [
        () => page.request.get(app.home, { maxRedirects: 0, timeout: 20_000 }),
        () => page.request.post("/bff/ops/notifications.list", { data: { limit: 1 }, headers: { origin: app.url }, timeout: 20_000 }),
      ];
      for (const ask of asked) {
        const status = await ask().then((r) => String(r.status())).catch((error: unknown) => String(error).split("\n", 1)[0]);
        answers += 1;
        if (status !== "200") wrong.push(`${new Date().toISOString()} ${app.id}: ${status ?? ""}`);
      }
    }));
    await setTimeout(2000);
  }
  console.warn(`${String(answers)} answers, ${String(wrong.length)} wrong`);
  expect(wrong).toEqual([]);
  for (const { app, page } of people) {
    await page.goto(app.home);
    await expect(page).not.toHaveURL(/login/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
});
