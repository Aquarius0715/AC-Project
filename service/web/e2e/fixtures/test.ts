// The test object of the suite: every project passes its app (fixtures/apps.ts) as the `app` option.
import { test as base } from "@playwright/test";
import { APPS, type App } from "./apps";
import { must } from "./must";
import { watchBrowser, watchContext } from "./visits";

export const test = base.extend<object, { app: App }>({
  app: [must(APPS[0]), { option: true, scope: "worker" }],
  // the screens the run opens (fixtures/visits.ts): the contexts a spec opens itself, and each test's own
  browser: [async ({ browser }, use) => { watchBrowser(browser); await use(browser); }, { scope: "worker" }],
  context: async ({ context }, use) => { await watchContext(context); await use(context); },
  // page.goto waits until the app's page has hydrated (UIProviders sets <html data-hydrated>): a click or a keystroke
  // before that is lost, which made specs flaky on a busy CI runner. Only the app's own HTML pages carry the mark.
  page: async ({ page, baseURL }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      const isOwn = !baseURL || new URL(page.url()).origin === new URL(baseURL).origin; // not the identity provider's pages
      if (isOwn && response?.headers()["content-type"]?.includes("text/html")) {
        await page.waitForFunction(() => document.documentElement.dataset.hydrated === "1", null, { timeout: 15_000 }).catch(() => { /* a page that never hydrates fails in its own assertions */ });
      }
      return response;
    };
    await use(page);
  },
});


/** What WebKit reports as a page error when the next page is opened while the last one still loads something. The same tests on Chromium still see a request that really fails. */
export const CANCELLED_LOAD = /due to access control checks|^Load failed$/;

/** Text that means a page failed instead of rendering (error boundary, not-found, framework error). */
export const FAILED_PAGE = /This page isn’t available|Application error|Something went wrong|Unhandled Runtime Error/;

export {expect} from "@playwright/test";