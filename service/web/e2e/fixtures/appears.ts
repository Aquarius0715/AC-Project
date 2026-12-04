import type { Locator } from "@playwright/test";

/** Whether the element comes: a test skips without what the stack does not have, and not because the page still loads (IR976). */
export const appears = (what: Locator): Promise<boolean> => what.first().waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
