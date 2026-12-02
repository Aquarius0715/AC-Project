// The screens a run opens (E2E screen coverage, IR932): every browser context of the suite records the URL of each
// page its tabs load or reach by client-side navigation, so a screen a spec reaches by a click counts as well as one it
// opens by URL. The global teardown (./screens.ts) maps the URLs to the apps' pages.
import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { watchControls } from "./controls";

/** One file per worker process; the teardown reads them all. */
export const VISITS_DIR = path.resolve(__dirname, "../test-results/.visits");

const record = (url: string) => {
  if (!url.startsWith("http")) return; // about:blank, data: and the like
  fs.mkdirSync(VISITS_DIR, { recursive: true });
  fs.appendFileSync(path.join(VISITS_DIR, `${String(process.pid)}.txt`), `${url}\n`);
};

const watched = new WeakSet<BrowserContext>();

const watchPage = (page: Page) => {
  page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) record(request.url()); }); // server redirects too
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) record(frame.url()); }); // client-side navigation
};

/** Records every page of the context, now and later, and the controls they show and a spec operates (./controls.ts). */
export const watchContext = async (context: BrowserContext) => {
  if (watched.has(context)) return;
  watched.add(context);
  for (const page of context.pages()) watchPage(page);
  context.on("page", watchPage);
  await watchControls(context, VISITS_DIR);
};

/** Records the contexts a spec opens itself (browser.newContext), as the scenarios and the sign-out specs do. */
export const watchBrowser = (browser: Browser) => {
  const open = browser.newContext.bind(browser);
  const watchedOpen: Browser["newContext"] = async (options) => {
    const context = await open(options);
    await watchContext(context);
    return context;
  };
  Object.defineProperty(browser, "newContext", { value: watchedOpen, configurable: true, writable: true }); // the method's name is Playwright's
};
