// AT-X01-N ③ for the technician (FR-X01, FR-T01–FR-T04, FR-T07, FR-T10–FR-T13, IR44, IR281–IR288): with Malay and
// Asia/Tokyo saved in Preferences, the overview speaks Malay — tiles, tabs, sort, the side cards and the QR scan dialog — while today's
// timeline stays in Kuala Lumpur hours and says so; an assigned job's workspace speaks Malay with its window in GMT+9,
// and so do its unit, on both tabs and with the 7-day period, the unit's alert evidence, the job's diagnostic control
// and the devices with one device's events. English and the earlier zone come back at the end, or in afterEach when
// the test fails. Nothing is acknowledged, resolved or sent (the dev data stays as it is). The walk through a job needs
// an assigned job: on the seed only tech-external-a has one (job-contractor-a), so the spec signs in as that technician;
// as tech-internal-a it had skipped the job part on a fresh seed (IR317).
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../../fixtures/test";
import { signIn } from "../../fixtures/auth";
import { displayZone, ENGLISH, MALAY, setDisplay } from "../../fixtures/display";

let context: BrowserContext | null = null, tech: Page | null = null, zoneBefore: string | null = null;

test.afterEach(async () => {
  if (tech && zoneBefore) await setDisplay(tech, ENGLISH, zoneBefore);
  await context?.close();
  context = tech = zoneBefore = null;
});

test("the technician overview in Malay keeps the timeline in Kuala Lumpur hours", async ({ browser, app }) => {
  context = await browser.newContext({ baseURL: app.url, storageState: { cookies: [], origins: [] } }); // not the project's tech-internal-a session
  const page = (tech = await context.newPage());
  await signIn(page, app, "tech-external-a");
  const zone = await displayZone(page);
  zoneBefore = zone;
  await setDisplay(page, MALAY, "Asia/Tokyo");
  await page.goto("/technician");
  const main = page.getByRole("main");
  await expect(page.getByRole("tab", { name: /^Hari ini \d+$/ })).toHaveAttribute("aria-selected", "true");
  await expect(main.getByRole("combobox", { name: "Isih" })).toContainText("Isih: Keterukan, paling teruk dahulu");
  for (const name of ["Hari ini — diisih mengikut keterukan, tarikh akhir, kemajuan", /^Hari ini · /, /^Amaran pada unit saya \(\d+\)$/, "Laporan saya"]) await expect(main.getByRole("heading", { name })).toBeVisible();
  await expect(main).toContainText("Unit yang ditugaskan");
  await expect(main).toContainText("Garis masa dalam waktu Kuala Lumpur (Asia/Kuala_Lumpur)."); // another display zone
  // the QR scan dialog (IR288): an unknown label reads as unavailable, in Malay
  await page.getByRole("button", { name: /Imbas QR/ }).click();
  const qr = page.getByRole("dialog", { name: "Imbas QR unit" });
  await qr.getByLabel("Kod label, nombor siri peranti atau ID unit").fill("ac-unit:00000000-0000-4000-8000-000000000000");
  await qr.getByRole("button", { name: "Imbas", exact: true }).click();
  await expect(qr.getByRole("status")).toContainText("Halaman tidak tersedia");
  await page.keyboard.press("Escape");
  await expect(qr).toBeHidden();
  await page.getByRole("tab", { name: /^Semua yang ditugaskan \d+$/ }).click();
  await page.waitForURL(/tab=all/);
  await expect(main.getByRole("heading", { name: "Semua yang ditugaskan — diisih mengikut keterukan" })).toBeVisible();
  const job = main.locator("a[href^='/technician/jobs/']").first();
  if (await job.count()) {
    await job.click();
    await page.waitForURL(/\/technician\/jobs\/[^/?]+$/);
    for (const name of ["Kemajuan senarai semak", "Kerja & unit", "Versi & simpan automatik"]) await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: "Gambaran keseluruhan", exact: true })).toBeVisible();
    await expect(main).toContainText(/GMT\+9/); // the work window in the display zone
    // the site's access instructions, as written, and inside the window the unit's alert evidence and diagnostics for
    // an assigned job too (Figma 423:604, IR94, IR283, IR317)
    await expect(main.getByRole("term").filter({ hasText: /^Akses$/ })).toBeVisible();
    await expect(main).toContainText("Ring the demo bell (fictional)"); // the seed property's entry instructions stay as written
    // inside the window the links show for an assigned job (Mulakan kerja) and for one in progress (its save button, after
    // another spec checked the job in); a spec may have checked it in already, so either counts
    if (await main.getByRole("button", { name: /Mulakan kerja|Simpan/ }).count()) {
      for (const name of ["Bukti amaran", "Diagnostik"]) await expect(main.getByRole("link", { name, exact: true }).first()).toBeVisible();
    }
    // the job's unit (IR283): the register, the history and alerts, then Monitoring with another period in the URL
    await main.getByRole("link", { name: "Unit", exact: true }).click();
    await page.waitForURL(/\/technician\/units\/[^/?]+\?jobId=/);
    for (const name of ["Daftar unit", "Pemantauan siri masa", "Sejarah penyelenggaraan", /^Amaran terbuka \(\d+\)$/, /^Komponen \(\d+\)$/]) await expect(main.getByRole("heading", { name })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Daftar", exact: true })).toHaveAttribute("aria-selected", "true");
    await main.getByRole("tab", { name: "Pemantauan", exact: true }).click();
    await page.waitForURL(/metric=/);
    await expect(main.getByRole("heading", { name: /· 24 j terakhir \(bergerak\)$/ })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Peristiwa dalam tempoh ini" })).toBeVisible();
    await main.getByRole("tab", { name: "7 hari", exact: true }).click();
    await page.waitForURL(/period=7d/);
    await expect(main.getByRole("heading", { name: /· 7 hari terakhir \(hari kalendar Kuala Lumpur\)$/ })).toBeVisible();
    // the unit's alert evidence (IR284): the policy's condition or that there is none, resolution, history, related
    await main.getByRole("tab", { name: "Daftar", exact: true }).click();
    await main.getByRole("link", { name: "Bukti amaran", exact: true }).click();
    await page.waitForURL(/\/technician\/units\/[^/?]+\/alerts/);
    await expect(main.getByRole("heading", { name: "Bukti amaran", exact: true })).toBeVisible();
    if (await main.getByRole("heading", { name: "Penyelesaian", exact: true }).count()) {
      for (const name of ["Sejarah amaran", "Berkaitan"]) await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(main).toContainText(/Dasar: |Tiada dasar/); // the condition, or the Related list's Policy row without one (IR877)
      await expect(main.getByRole("button", { name: "Selesaikan amaran" }).or(main.getByText(/^Diselesaikan .* — /))).toBeVisible(); // open: resolve with a reason; resolved: when and why
    } else await expect(main).toContainText("Tiada amaran pada unit ini");
    // the job's diagnostic control (IR286): its cards in Malay, nothing sent
    await main.getByRole("link", { name: "Kembali", exact: true }).click();
    await page.waitForURL(/\/technician\/units\/[^/?]+\?jobId=/);
    const control = main.getByRole("link", { name: "Diagnostik", exact: true });
    if (await control.count()) {
      await control.click();
      await page.waitForURL(/\/control\?jobId=/);
      await expect(main.getByRole("heading", { name: "Kawalan diagnostik", exact: true })).toBeVisible();
      for (const name of ["Tindakan diagnostik biasa", "Keadaan semasa unit", "Sejarah arahan — kerja ini", "Larian ujian", "Kebenaran"]) await expect(main.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(main.getByRole("button", { name: "Semak & hantar" })).toBeVisible();
    }
  }
  // the devices of the assigned units (IR287): the list, then one device's events
  await page.goto("/technician/devices");
  await expect(main.getByRole("heading", { name: "Peranti — unit yang ditugaskan", exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: /^Semua \d+$/ })).toBeVisible();
  const events = main.getByRole("link", { name: "Peristiwa peranti", exact: true });
  if (await events.count()) {
    await events.click();
    await page.waitForURL(/\/technician\/devices\/[^/?]+$/);
    await expect(main).toContainText(/Peristiwa peranti|Peristiwa peranti dibuka semasa/);
    await expect(main.getByRole("link", { name: "Butiran peranti", exact: true })).toBeVisible();
  }
  await setDisplay(page, ENGLISH, zone);
  zoneBefore = null;
  await page.goto("/technician");
  await expect(page.getByRole("main").getByRole("heading", { name: "Today — sorted by severity, deadline, progress" })).toBeVisible();
});
