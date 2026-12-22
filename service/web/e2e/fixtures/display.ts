// The signed-in user's display language and time zone (Preferences, FR-X01, IR258), set on the page in either language.
// Specs that change them put English and the earlier zone back in afterEach: it also runs after a test timeout, while a
// finally block in a timed-out test only runs once the page is gone (R256 left a user in Malay that way).
import { expect, type Page } from "@playwright/test";

// the English choice as each language names it: "Bahasa Inggeris" (ms), "Bahasa Inggris" (id), "英語" (ja)
export const ENGLISH = /English|Inggeris|Inggris|英語/;
export const MALAY = /^Bahasa Melayu$/;
export const JAPANESE = /^日本語$/;
export const INDONESIAN = /^Bahasa Indonesia$/;
const SAVE = /Save preferences|Simpan keutamaan|Simpan preferensi|^設定を保存$/;
const SAVED = /Preferences saved|Keutamaan disimpan|Preferensi disimpan|設定を保存しました/;

/** Saves Preferences and waits for the Server Action's answer and its toast (Save is also disabled while pending). */
export async function savePreferences(page: Page) {
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/settings/preferences");
  await page.getByRole("button", { name: SAVE }).click();
  await answered;
  await expect(page.getByText(SAVED).last()).toBeVisible();
}

/** The time zone search select of Preferences (IR1048): the only search select on the page; its id is the zone. */
export const zoneField = (page: Page) => page.locator("main input[data-value]").first();

/** Chooses the display time zone `zone` (an IANA name, the start of its label) on Preferences. */
export async function chooseZone(page: Page, zone: string) {
  const input = zoneField(page);
  await input.click();
  await input.fill(zone);
  await page.locator(`[role="option"][data-value="${zone}"]`).click();
  await expect(input).toHaveAttribute("data-value", zone);
}

/** The saved display time zone. */
export async function displayZone(page: Page): Promise<string> {
  await page.goto("/settings/preferences");
  await expect(page).toHaveURL(/\/settings\/preferences/); // another page's first list would be taken for the time zone
  return (await zoneField(page).getAttribute("data-value")) ?? "";
}

/** Saves a display language and time zone, whichever language the page shows; nothing when they are already set. */
export async function setDisplay(page: Page, language: RegExp, zone: string) {
  await page.goto("/settings/preferences");
  await chooseZone(page, zone);
  const choice = page.getByRole("button", { name: language });
  if ((await choice.getAttribute("aria-pressed")) !== "true") await choice.click();
  if (await page.getByRole("button", { name: SAVE }).isEnabled()) await savePreferences(page);
}
