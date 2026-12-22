// Job history (FR-P07, FR-P08, IR589, IR614): the list opens on the last 90 days, where a cancelled job or one whose
// delegation ended unfinished counts by when it ended. When the 90 days hold no job but the company has older ones, the
// empty list says how many and "Show all time" lists them. The CI seed's 90 days hold its job, so there the list itself
// is checked. The list's tabs, sort and period live in the URL; a job's timeline filters its events, and the
// communication form refuses an empty message and clears a typed one (IR933). Nothing is written: no note is saved.
import { choose } from "../../fixtures/select";
import { test, expect } from "../../fixtures/test";
import { appears } from "../../fixtures/appears";

test("an empty 90-day history leads to the jobs under all time", async ({ page }) => {
  await page.goto("/partner/history");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: /^Your jobs — / })).toBeVisible();
  const empty = main.getByRole("heading", { name: "No jobs in the last 90 days" });
  if (await empty.count()) {
    await expect(main).toContainText(/\d+ jobs? of your company (is|are) older than 90 days/);
    await main.getByRole("button", { name: "Show all time" }).click();
    await page.waitForURL(/period=all/);
  }
  await expect(main.getByRole("table")).toBeVisible();
  await expect(main.getByRole("table").getByRole("row").nth(1)).toBeVisible();
});

test("the history's tabs, sort and period are URL state, and a job's timeline filters its events", async ({ page }) => {
  await page.goto("/partner/history?period=all");
  const main = page.getByRole("main");
  for (const [tab, value] of [["Active", "active"], ["Review", "review"], ["Completed", "completed"], ["Delegation ended", "ended"]] as const) {
    await main.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await page.waitForURL((u) => u.searchParams.get("tab") === value);
  }
  await main.getByRole("tab", { name: /^All/ }).click();
  await page.waitForURL((u) => !u.searchParams.has("tab"));
  await main.getByRole("combobox", { name: "Sort" }).selectOption("status");
  await page.waitForURL((u) => u.searchParams.get("sort") === "status");
  await main.getByRole("combobox", { name: "Period" }).selectOption("90d");
  await page.waitForURL((u) => !u.searchParams.has("period"));
  await main.getByRole("combobox", { name: "Period" }).selectOption("all");
  await page.waitForURL((u) => u.searchParams.get("period") === "all");

  await main.getByRole("link", { name: /^Open the history of / }).first().click();
  await page.waitForURL((u) => u.searchParams.has("jobId"));
  await expect(main.getByRole("heading", { name: /^Job history — / })).toBeVisible();
  for (const view of ["Customer-visible", "Internal", "All events"]) {
    const filter = main.getByRole("button", { name: new RegExp(String.raw`^${view}\s*\(\d+\)$`) }); // the timeline's filter, with its count
    await filter.click();
    await expect(filter).toHaveAttribute("aria-pressed", "true");
  }
  const job = main.getByRole("combobox", { name: "Job", exact: true }).first(); // the card's job switcher
  await choose(job, /./);

  // the form: the role, channel and template choose; an empty message is refused, a typed one is cleared, nothing saved
  const save = main.getByRole("button", { name: /^(Save note & create preview|Create preview)$/ });
  test.skip(!(await appears(save)), "this job's delegation is closed: it takes no communication");
  await main.getByRole("combobox", { name: "Template" }).selectOption("completion");
  await main.getByRole("combobox", { name: "Channel" }).selectOption({ index: 0 });
  const internal = main.getByRole("button", { name: "Internal (default)" });
  if (await internal.count()) {
    await main.getByRole("button", { name: "Customer-visible", exact: true }).click();
    await internal.click();
  }
  await save.click();
  await expect(main).toContainText("A message is required — nothing was saved");
  const message = main.getByRole("textbox", { name: /^Message \(1–2000 chars\)/ });
  await message.fill("E2E: not saved");
  await main.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(message).toHaveValue("");
  await main.getByRole("link", { name: "Job history" }).first().click();
  await page.waitForURL((u) => !u.searchParams.has("jobId"));
});
