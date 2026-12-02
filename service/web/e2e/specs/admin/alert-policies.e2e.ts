// HQ alert policies (FR-A05, FR-A12, DD-A05 items 7–8, Figma Admin 38:5 / 356:3714, IR345): “+ New policy” asks for the owner
// customer first; the draft starts off, at priority 50; Save policy checks the name and the recipients before anything
// is sent; recipients come from notifications.recipients; the created policy opens by its policyId; an edit shows in the
// footer; Delete policy removes it. A policy left behind by a failed run is deleted in afterEach through the app's
// operation relay (policies.delete with its version). The unit page's “+ New policy for …” opens the same draft. The
// relay's idempotency keys are made here, not in the page: crypto.randomUUID is missing from a page served over plain
// HTTP, as the shared test environment's are (DEC-93).
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures/test";
import { expectAccessible } from "../../fixtures/a11y";
import { selectForURL } from "../../fixtures/select";
import { must } from "../../fixtures/must";

let created: string | null = null;

test.afterEach(async ({ page }) => {
  if (!created) return;
  const status = await page.evaluate(async ({ id, key }) => {
    const got = await fetch("/bff/ops/policies.get", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ policyId: id }) });
    if (got.status === 404) return 200; // the test deleted it
    const body: unknown = await got.json();
    const data: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "data") : null;
    const version: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "version") : null;
    const deleted = await fetch("/bff/ops/policies.delete", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key, "X-Expected-Version": typeof version === "number" ? String(version) : "" }, body: JSON.stringify({ policyId: id }),
    });
    return deleted.status;
  }, { id: created, key: randomUUID() });
  expect(status).toBe(200);
  created = null;
});

test("HQ creates an alert policy for a customer, edits it and deletes it", async ({ page }) => {
  const name = `E2E too hot ${String(Date.now())}`;
  await page.goto("/admin/alerts?tab=policies");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "New policy" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "New alert policy" })).toBeVisible();
  await expectAccessible(page, '[role="dialog"]'); // the open dialog (IR360)
  const owner = dialog.getByRole("combobox", { name: "Owner (customer)" });
  await owner.click();
  await owner.fill("Demo Customer A");
  await page.getByRole("option", { name: "Demo Customer A" }).click(); // the list opens over the dialog
  await dialog.getByRole("button", { name: "Start the policy" }).click();
  await page.waitForURL(/tab=policies&new=[0-9a-f-]{36}/);

  // the draft: off, priority 50, in-app always on, nobody notified yet
  await expect(main.getByRole("switch", { name: "Enabled" })).toHaveAttribute("aria-checked", "false");
  await expect(main.getByRole("spinbutton", { name: /^Priority/ })).toHaveValue("50"); // a field's name includes its hint
  await expect(main.getByRole("checkbox", { name: "In-app" })).toBeDisabled();
  await expect(main).toContainText("Owner (customer) · fixed after creation");
  await expect(main).toContainText("New policy · not saved yet");
  await main.getByRole("button", { name: "Save policy" }).click(); // checked before anything is sent
  await expect(main).toContainText("2 problems to fix · nothing saved");
  await expect(main).toContainText("Add at least one recipient");

  await main.getByRole("textbox", { name: /^Name/ }).fill(name);
  await main.getByRole("button", { name: "Add recipient" }).click();
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("heading", { name: "Add recipients" })).toBeVisible();
  await picker.getByRole("checkbox", { name: /^hq-operator/ }).check(); // HQ with alert.read, next to the customer's users
  await picker.getByRole("button", { name: "Add 1 recipient" }).click();
  await expect(main.getByRole("button", { name: "Remove hq-operator" })).toBeVisible();
  await main.getByRole("button", { name: "Save policy" }).click();
  await page.waitForURL(/policyId=[0-9a-f-]{36}/);
  created = new URL(page.url()).searchParams.get("policyId");
  await expect(main.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
  await expect(main).toContainText("Policy v1");
  await expect(main).toContainText("made by hq-operator");
  await expect(main).toContainText("Not attached to any unit yet");
  await expect(main).toContainText("No unsaved changes");

  // an edit shows in the footer; Discard puts it back; Save makes version 2
  await main.getByRole("switch", { name: "Enabled" }).click();
  await expect(main).toContainText("1 unsaved change · Enabled");
  await main.getByRole("button", { name: "Discard" }).click();
  await expect(main).toContainText("No unsaved changes");
  await main.getByRole("spinbutton", { name: /^For \(s\)/ }).fill("120");
  await main.getByRole("button", { name: "Save policy" }).click();
  await expect(main).toContainText("Policy v2");

  // Delete policy: not attached to any unit, so nothing is detached
  await main.getByRole("button", { name: "Delete policy" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("is deleted. It is not attached to any unit.");
  await confirm.getByRole("button", { name: "Delete policy" }).click();
  await page.waitForURL((u) => !u.searchParams.has("policyId"));
  await expect(main.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
});

test("the unit page's new-policy link opens a draft for that customer", async ({ page }) => {
  await page.goto("/admin/units");
  const main = page.getByRole("main");
  await main.getByRole("row", { name: /Demo Customer A/ }).click();
  await page.waitForURL(/customerId=/);
  await main.getByRole("tab", { name: /^Alert policies/ }).click();
  await page.waitForURL(/tab=policies/);
  await main.getByRole("link", { name: "New policy for Demo Customer A" }).click();
  await page.waitForURL(/\/admin\/alerts\?tab=policies&customerId=([0-9a-f-]{36})&new=\1$/); // scoped to that customer
  await expect(main.getByRole("heading", { name: /New alert policy/ })).toBeVisible();
  await expect(main).toContainText("Demo Customer A");
  await main.getByRole("button", { name: "Discard" }).click(); // nothing is created
  await page.waitForURL((u) => !u.searchParams.has("new"));
});

// DD-A05 item 8 (Figma 268:2, IR346): the Policies tab shares the alerts' customer → property → unit scope; scoped to a
// customer, “+ New policy for <customer>” opens its draft at once; “Only if …” limits the days and hours; Show disabled
// off hides a disabled policy unless it is open; a unit scope lists the policies attached to that unit (the seed has
// only the default policy); switching tabs keeps the scope.
test("the Policies tab's scope, Show disabled and a scoped new policy with active hours", async ({ page }) => {
  const name = `E2E office hours ${String(Date.now())}`;
  await page.goto("/admin/alerts?tab=policies");
  const main = page.getByRole("main");
  await selectForURL(page, main.getByRole("combobox", { name: "Customer" }), { label: "Demo Customer A" }, /customerId=/);
  await main.getByRole("button", { name: "New policy for Demo Customer A" }).click();
  await page.waitForURL((u) => u.searchParams.get("tab") === "policies" && !!u.searchParams.get("new") && u.searchParams.get("new") === u.searchParams.get("customerId"));

  await expect(main).toContainText("Any day · any time");
  await main.getByRole("checkbox", { name: "Only on some days and times" }).check();
  await expect(main).toContainText("only 08:00–19:00 on weekdays");
  await main.getByRole("button", { name: "Mon", exact: true }).click();
  await expect(main).toContainText("only 08:00–19:00 on Tue, Wed, Thu, Fri");
  await main.getByRole("textbox", { name: /^Name/ }).fill(name);
  await main.getByRole("button", { name: "Add recipient" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByRole("checkbox", { name: /^hq-operator/ }).check();
  await picker.getByRole("button", { name: "Add 1 recipient" }).click();
  await main.getByRole("button", { name: "Save policy" }).click();
  await page.waitForURL(/policyId=[0-9a-f-]{36}/);
  created = new URL(page.url()).searchParams.get("policyId");
  await expect(main).toContainText("only 08:00–19:00 on Tue, Wed, Thu, Fri"); // as saved
  expect(new URL(page.url()).searchParams.get("customerId")).toBeTruthy(); // still scoped

  // Show disabled off: the new policy is off, yet it stays listed while it is open
  const list = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Alert policies", exact: true }) });
  await main.getByRole("checkbox", { name: "Show disabled" }).uncheck();
  await expect(list.getByRole("button", { name: new RegExp(name) })).toBeVisible();
  await list.getByRole("button", { name: /Default policy/ }).click();
  await expect(list.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
  await main.getByRole("checkbox", { name: "Show disabled" }).check();
  await expect(list.getByRole("button", { name: new RegExp(name) })).toBeVisible();

  // a unit scope: the policies attached to it — the new policy is not attached, the default policy is on every unit
  await main.getByRole("combobox", { name: "Unit" }).selectOption({ label: "Bedroom AC" });
  await page.waitForURL(/unitId=/);
  await expect(main).toContainText("Showing the policies attached to Bedroom AC: Default policy.");
  await expect(list.getByRole("button", { name: new RegExp(name) })).toHaveCount(0);
  // switching tabs keeps the scope
  await main.getByRole("tab", { name: /^Alerts/ }).click();
  await page.waitForURL((u) => !u.searchParams.has("tab") && u.searchParams.has("unitId") && u.searchParams.has("customerId"));
  await expect(main.getByRole("heading", { name: "Open alerts · Demo Customer A", exact: true })).toBeVisible();
});

// DD-A05 item 9 (Figma 268:2, IR347): the default policy's six rules; a rule's limit saved for every unit and put back;
// a customer's switch of one rule with a reason, switched back on; a rule copied as a customer's policy (the owner is
// asked, the draft carries the rule's name and condition, nothing is saved); a rule whose metric no policy may watch
// cannot be copied. afterEach puts the limits and the switch back through the operation relay if a run stopped halfway.
interface DefaultPolicy { id: string; version: number; rules: { ruleKey: string; threshold: number }[]; ruleSettings: { ruleKey: string; customerId: string; enabled: boolean; version: number }[] }
const isObject = (v: unknown): v is object => typeof v === "object" && v !== null;
/** The default policy in a policies.list answer: its id, version and the two lists the test restores, checked. */
function firstDefault(body: unknown): DefaultPolicy {
  const data: unknown = isObject(body) ? Reflect.get(body, "data") : null;
  const items: unknown = isObject(data) ? Reflect.get(data, "items") : null;
  const p: unknown = Array.isArray(items) ? items.at(0) : null;
  const isPolicy = (x: unknown): x is DefaultPolicy => {
    if (!isObject(x)) return false;
    const hasIdentity = typeof Reflect.get(x, "id") === "string" && typeof Reflect.get(x, "version") === "number";
    return hasIdentity && Array.isArray(Reflect.get(x, "rules")) && Array.isArray(Reflect.get(x, "ruleSettings"));
  };
  if (!isPolicy(p)) throw new Error("policies.list returned no default policy");
  return p;
}
const relay = async (page: Page, operation: string, payload: unknown, expectedVersion?: number) => {
  return page.evaluate(async ({ op, input, version, key }) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (version !== undefined) Object.assign(headers, { "Idempotency-Key": key, "X-Expected-Version": String(version) });
    const r = await fetch(`/bff/ops/${op}`, { method: "POST", body: JSON.stringify(input), headers });
    const body: unknown = await r.json();
    return { status: r.status, body };
  }, { op: operation, input: payload, version: expectedVersion, key: randomUUID() });
};
let before: DefaultPolicy | null = null;

test.afterEach(async ({ page }) => {
  if (!before) return;
  const listed = await relay(page, "policies.list", { limit: 1, filters: { kind: "default_alert" } });
  const now = firstDefault(listed.body);
  if (JSON.stringify(now.rules) !== JSON.stringify(before.rules)) {
    const saved = await relay(page, "policies.save", { id: now.id, kind: "default_alert", rules: before.rules }, now.version);
    expect(saved.status).toBe(200);
  }
  for (const s of now.ruleSettings) {
    const turnedOffHere = !s.enabled && must(before).ruleSettings.every((b) => !(b.ruleKey === s.ruleKey && b.customerId === s.customerId) || b.enabled);
    if (!turnedOffHere) continue; // a switch the test turned off, not one that was off before it
    const switched = await relay(page, "policies.setDefaultRule", { policyId: now.id, ruleKey: s.ruleKey, customerId: s.customerId, enabled: true }, s.version);
    expect(switched.status).toBe(200);
  }
  before = null;
});

test("the default policy's rules, a customer's switch and a rule copied as a customer policy", async ({ page }) => {
  await page.goto("/admin/alerts?tab=policies");
  const listed = await relay(page, "policies.list", { limit: 1, filters: { kind: "default_alert" } });
  before = firstDefault(listed.body);
  const main = page.getByRole("main");
  const list = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Alert policies", exact: true }) });
  await list.getByRole("button", { name: /Default policy/ }).click();
  await page.waitForURL(/policyId=/);
  await expect(main.getByRole("heading", { name: "Default policy › Ventilation" })).toBeVisible();
  const rules = main.getByRole("region", { name: "Rules" });
  await expect(rules.getByRole("button")).toHaveCount(6);

  // a limit for every unit: Refrigerant low pressure ≤ 350 kPa → 340, saved, then put back
  await rules.getByRole("button", { name: /Refrigerant low pressure/ }).click();
  await expect(main).toContainText("rule 3 of 6");
  await expect(main.getByRole("textbox", { name: /^Metric/ })).toHaveValue("Refrigerant pressure"); // fixed for a default rule
  const threshold = main.getByRole("spinbutton", { name: /^Alert when ≤/ });
  await threshold.fill("340");
  await expect(main).toContainText("1 rule changed · Refrigerant low pressure");
  await main.getByRole("button", { name: "Save policy" }).click();
  await page.getByText("Default limits saved for every unit").last().waitFor();
  // IR681: counted once, at the toast, with no retry — the saved version is already on the screen when "saved" shows
  expect(await main.textContent()).toContain(`Policy v${String(before.version + 1)}`);
  await expect(main).toContainText("No unsaved changes");
  await page.getByText("Default limits saved for every unit").waitFor({ state: "detached" }); // the next toast is a new one
  await threshold.fill("350");
  await main.getByRole("button", { name: "Save policy" }).click();
  await expect(main).toContainText(`Policy v${String(before.version + 2)}`);

  // one customer's switch, with a reason, then back on
  const customerBRow = main.locator("div").filter({ has: page.getByRole("switch", { name: "Refrigerant low pressure for Demo Customer B" }) }).last();
  await customerBRow.getByRole("switch").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Switch “Refrigerant low pressure” off for Demo Customer B" })).toBeVisible();
  await dialog.getByLabel(/^Reason · optional/).fill("E2E rooftop unit replaced");
  await dialog.getByRole("button", { name: "Switch off" }).click();
  await expect(customerBRow).toContainText(/Off · by hq-operator, .* \(E2E rooftop unit replaced\)/);
  await customerBRow.getByRole("switch").click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch on" }).click();
  await expect(customerBRow).toContainText(/^.*On · by hq-operator/);

  // copy: Ventilation (CO₂) becomes a draft for the owner chosen; a metric no policy may watch cannot be copied
  await rules.getByRole("button", { name: /Clogged filter/ }).click();
  await expect(main).toContainText("is not a metric a customer policy can watch, so this rule cannot be copied.");
  await rules.getByRole("button", { name: /^Ventilation/ }).click();
  await main.getByRole("button", { name: "Copy as a customer policy" }).click();
  const owner = page.getByRole("dialog").getByRole("combobox", { name: "Owner (customer)" });
  await owner.click();
  await owner.fill("Demo Customer A");
  await page.getByRole("option", { name: "Demo Customer A" }).click(); // the list opens over the dialog
  await page.getByRole("dialog").getByRole("button", { name: "Start the policy" }).click();
  await page.waitForURL((u) => u.searchParams.get("from") === "ventilation_co2" && !!u.searchParams.get("new"));
  await expect(main.getByRole("textbox", { name: /^Name/ })).toHaveValue("Ventilation");
  await expect(main.getByRole("spinbutton", { name: /^Alert when ≥/ })).toHaveValue("1000");
  await main.getByRole("button", { name: "Discard" }).click(); // nothing is created
  await page.waitForURL((u) => !u.searchParams.has("new") && !u.searchParams.has("from"));
});

// DD-A05 item 7 (Figma 38:5, IR348): the notification preview (notifications.preview with the policy's severity) and
// the demo test (automations.simulate: nothing is stored) of a policy attached to Bedroom AC on its unit page. The
// threshold is 45 °C, far above the demo's readings, so the policy never alerts for real while it is on; deleting it
// detaches it again.
test("the notification preview and the demo test of a policy attached to a unit", async ({ page }) => {
  const name = `E2E hot room ${String(Date.now())}`;
  await page.goto("/admin/alerts?tab=policies");
  const main = page.getByRole("main");
  await selectForURL(page, main.getByRole("combobox", { name: "Customer" }), { label: "Demo Customer A" }, /customerId=/);
  await main.getByRole("button", { name: "New policy for Demo Customer A" }).click();
  await page.waitForURL(/new=/);
  await main.getByRole("textbox", { name: /^Name/ }).fill(name);
  await main.getByRole("spinbutton", { name: /^Alert when ≥/ }).fill("45");
  await main.getByRole("spinbutton", { name: /^Recover/ }).fill("43");
  await main.getByRole("button", { name: "Add recipient" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /^hq-operator/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Add 1 recipient" }).click();

  // the preview before saving: what hq-operator is shown for a unit of the customer, at the policy's severity
  const preview = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Notification preview", exact: true }) }).last(); // the editor card is a section too
  await expect(preview).toContainText(/What hq-operator sees for .+ \(notifications\.preview · in-app\)\./);
  await expect(preview).toContainText(/Alert on /);
  await expect(preview).toContainText("Warning");
  await main.getByRole("button", { name: "Critical", exact: true }).click();
  await expect(preview).toContainText("Critical");
  const check = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Test with demo data", exact: true }) }).last(); // the editor card is a section too
  await expect(check).toContainText("Save the policy first: the test evaluates the saved version.");
  await main.getByRole("button", { name: "Save policy" }).click();
  await page.waitForURL(/policyId=[0-9a-f-]{36}/);
  created = new URL(page.url()).searchParams.get("policyId");
  await expect(check).toContainText("Attach the policy to a unit first: the test runs on one of its units.");

  // attach it on Bedroom AC's unit page, then back by the unit's Edit link (scoped to the customer and the unit)
  await page.goto("/admin/alerts");
  // the alert of Demo Customer A's Bedroom AC, not the first one: once the live IoT unit of Demo Customer B has an alert of
  // its own, the first one belongs to a customer this policy is not for
  await main.getByRole("button", { name: /Possible open window.*Demo Customer A · Bedroom AC/ }).click();
  // the detail follows the URL after the server re-render: wait for it to show the clicked alert, or "Open unit" belongs to
  // the alert selected before (the first one, the live unit of Demo Customer B)
  await page.waitForURL(/alertId=/);
  const picked = must(new URL(page.url()).searchParams.get("alertId"));
  await expect(main.getByRole("link", { name: "Request maintenance" })).toHaveAttribute("href", new RegExp(`alertId=${picked}$`));
  await main.getByRole("link", { name: "Open unit", exact: true }).click();
  await page.waitForURL(/unitId=/);
  await main.getByRole("button", { name: "Attach policy" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: new RegExp(name) }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Attach 1 policy" }).click();
  await main.locator(`a[href*="policyId=${created ?? ""}"]`).click();
  await page.waitForURL((u) => u.searchParams.get("policyId") === created && u.searchParams.has("unitId"));
  await expect(main).toContainText("Attached to 1 unit of Demo Customer A: Bedroom AC");

  // the test: off, then on at the reading and just below it
  await expect(check.getByRole("spinbutton", { name: "Reading" })).toHaveValue("45");
  await check.getByRole("button", { name: "Evaluate (demo)" }).click();
  await expect(check.getByRole("status")).toHaveText("No alert: the policy is off. Switch it on and save it to test it.");
  await main.getByRole("switch", { name: "Enabled" }).click();
  await main.getByRole("button", { name: "Save policy" }).click();
  await expect(main).toContainText("Policy v2");
  await check.getByRole("button", { name: "Evaluate (demo)" }).click();
  await expect(check.getByRole("status")).toHaveText("45 °C on Bedroom AC raises an alert and notifies the recipients — simulated, nothing is stored.");
  await check.getByRole("spinbutton", { name: "Reading" }).fill("44.9");
  await check.getByRole("button", { name: "Evaluate (demo)" }).click();
  await expect(check.getByRole("status")).toHaveText("No alert: 44.9 °C does not meet ≥ 45 °C.");

  // deleting detaches it from Bedroom AC
  await main.getByRole("button", { name: "Delete policy" }).click();
  await expect(page.getByRole("dialog")).toContainText("is detached from 1 unit and deleted.");
  await page.getByRole("dialog").getByRole("button", { name: "Delete policy" }).click();
  await page.waitForURL((u) => !u.searchParams.has("policyId"));
});

// IR348: the default policy's rules are tested the same way, on a unit of the scoped customer whose rule is on; a rule
// whose metric takes no synthetic reading (AC offline: a heartbeat gap) says so. Nothing is stored.
test("the default policy's demo test on a unit of the scoped customer", async ({ page }) => {
  await page.goto("/admin/alerts?tab=policies");
  const main = page.getByRole("main");
  await selectForURL(page, main.getByRole("combobox", { name: "Customer" }), { label: "Demo Customer A" }, /customerId=/);
  await main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Alert policies", exact: true }) }).getByRole("button", { name: /Default policy/ }).click();
  await page.waitForURL(/policyId=/);
  const rules = main.getByRole("region", { name: "Rules" });
  await rules.getByRole("button", { name: /^Dust \/ filter/ }).click();
  // the preview: what one of the customer's users is shown, at the rule's severity
  const preview = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Notification preview", exact: true }) }).last();
  await expect(preview).toContainText(/What .+ sees for .+ \(notifications\.preview · in-app\)\./);
  await expect(preview).toContainText(/Alert on /);
  await expect(preview).toContainText("Warning");
  const check = main.locator('section, [data-slot="card"]').filter({ has: page.getByRole("heading", { name: "Test with demo data", exact: true }) }).last();
  await expect(check.getByRole("spinbutton", { name: "Reading" })).toHaveValue("35");
  // clicked again until the page has hydrated: a click before that does nothing (a busy CI runner hydrates late; 1b4cc87)
  await expect(async () => {
    await check.getByRole("button", { name: "Evaluate (demo)" }).click();
    await expect(check.getByRole("status")).toHaveText(/^35 µg\/m³ on .+ raises an alert and notifies the recipients — simulated, nothing is stored\.$/, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await check.getByRole("spinbutton", { name: "Reading" }).fill("34.9");
  await check.getByRole("button", { name: "Evaluate (demo)" }).click();
  await expect(check.getByRole("status")).toHaveText("No alert: 34.9 µg/m³ does not meet ≥ 35 µg/m³.");
  await rules.getByRole("button", { name: /^AC offline/ }).click();
  await expect(check).toContainText("A synthetic reading cannot be entered for this rule's metric.");
});
