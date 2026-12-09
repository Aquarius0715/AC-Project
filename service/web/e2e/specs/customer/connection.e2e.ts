// A bad connection (IR985): a request whose answer is lost, or that is sent while offline, is made once, and what the user
// typed stays until it is sent. The test counts the requests with its own text and cancels them.
import { choose } from "../../fixtures/select";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { test, expect } from "../../fixtures/test";

const jobList = z.object({ data: z.object({ items: z.array(z.object({ id: z.string(), version: z.number(), symptom: z.string().nullish() })) }) });

/** The requests with the text, as the Core API lists them. */
async function requestsWith(page: Page, symptom: string): Promise<{ id: string; version: number }[]> {
  const res = await page.request.post("/bff/ops/jobs.list", { data: { limit: 100 }, headers: { origin: new URL(page.url()).origin } });
  const body: unknown = await res.json();
  return jobList.parse(body).data.items.filter((j) => j.symptom === symptom);
}

async function fillRequest(page: Page, symptom: string) {
  await page.goto("/customer/maintenance");
  await page.getByRole("button", { name: "New maintenance request" }).click();
  const dialog = page.getByRole("dialog");
  await choose(dialog.getByRole("combobox", { name: /^Unit/ }), /./);
  await dialog.getByLabel(/Symptoms/).fill(symptom);
  return dialog;
}

async function cancelAll(page: Page, symptom: string) {
  const jobs = await requestsWith(page, symptom);
  for (const job of jobs) {
    await page.request.post("/bff/ops/jobs.cancel", { data: { jobId: job.id, cancelReason: "E2E run: cleaning up." }, headers: { origin: new URL(page.url()).origin, "Idempotency-Key": crypto.randomUUID(), "X-Expected-Version": String(job.version) } });
  }
}

test("a request whose answer is lost is made once when it is sent again", async ({ page }) => {
  const symptom = `E2E: the answer is lost on the way ${crypto.randomUUID()}`;
  const dialog = await fillRequest(page, symptom);
  let lost = 0;
  await page.route("**/customer/maintenance**", async (route) => {
    if (route.request().method() !== "POST" || lost > 0) { await route.fallback(); return; }
    lost += 1;
    await route.fetch(); // the server makes the request, and the browser never hears of it
    await route.abort("connectionreset");
  });
  try {
    await dialog.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText(/service is unavailable/).first()).toBeVisible();
    expect(lost).toBe(1);
    expect(await requestsWith(page, symptom)).toHaveLength(1);
    await expect(dialog.getByLabel(/Symptoms/)).toHaveValue(symptom);
    await dialog.getByRole("button", { name: "Submit request" }).click();
    await page.waitForURL(/jobId=/);
    expect(await requestsWith(page, symptom)).toHaveLength(1);
  } finally {
    await cancelAll(page, symptom);
  }
});

test("a request sent while offline keeps its text and is sent when the connection is back", async ({ page, context }) => {
  const symptom = `E2E: sent without a connection ${crypto.randomUUID()}`;
  const dialog = await fillRequest(page, symptom);
  try {
    await context.setOffline(true);
    await dialog.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText(/service is unavailable/).first()).toBeVisible();
    await expect(dialog.getByLabel(/Symptoms/)).toHaveValue(symptom);
    await context.setOffline(false);
    await dialog.getByRole("button", { name: "Submit request" }).click();
    await page.waitForURL(/jobId=/);
    expect(await requestsWith(page, symptom)).toHaveLength(1);
  } finally {
    await context.setOffline(false);
    await cancelAll(page, symptom);
  }
});

test("a slow request is made once, however often the button is pressed", async ({ page }) => {
  const symptom = `E2E: pressed again while it is slow ${crypto.randomUUID()}`;
  const dialog = await fillRequest(page, symptom);
  await page.route("**/customer/maintenance**", async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => { setTimeout(done, 5000); });
    await route.fallback();
  });
  try {
    await dialog.getByRole("button", { name: "Submit request" }).dblclick();
    await page.waitForURL(/jobId=/);
    expect(await requestsWith(page, symptom)).toHaveLength(1);
  } finally {
    await cancelAll(page, symptom);
  }
});
