// End-to-end tests of the four web apps in API mode against the local stack (IR252): the compose backend and Keycloak,
// and the apps on ports 3000–3003 (or E2E_<APP>_URL). One project per app runs the shared specs and its own; each signs
// in once through the UI in its setup project. The specs restore what they change; they share the demo users, so they
// run one at a time. Run from service/web: `npm run e2e` (`-- --project=admin` for one app).
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import { APPS, type App } from "./fixtures/apps";
import { must } from "./fixtures/must";

// The browser of the run (IR954): Chromium, Microsoft Edge, or WebKit, Safari's engine. The pull requests run Chromium,
// e2e-browsers.yml the other two every night.
const BROWSERS = new Map<string, PlaywrightTestConfig["use"]>([
  ["chromium", devices["Desktop Chrome"]],
  ["msedge", { ...devices["Desktop Edge"], channel: "msedge" }],
  // one device pixel per pixel: at Safari's two, a frame takes about a second without a graphics card
  ["webkit", { ...devices["Desktop Safari"], deviceScaleFactor: 1 }],
]);
const PRESS = /specs\/shared\/press\.e2e\.ts$/;
const browser = must(BROWSERS.get(process.env.E2E_BROWSER ?? "chromium"));

export default defineConfig<object, { app: App }>({
  testDir: ".",
  outputDir: "./test-results",
  globalTeardown: "./fixtures/screens.ts", // E2E screen coverage: the screens the run opened (IR932)
  reporter: [["list"], ["html", { outputFolder: "./playwright-report", open: "never" }]],
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // E2E_SELF_SIGNED_TLS=1: the DAST stack's TLS edge signs localhost with the run's own certificate authority (IR946)
  use: { ...browser, viewport: { width: 1920, height: 1080 }, trace: "retain-on-failure", screenshot: "only-on-failure", ignoreHTTPSErrors: process.env.E2E_SELF_SIGNED_TLS === "1" },
  projects: [
    // first, before the other specs change what the screens show (IR982)
    ...APPS.map((app) => { return { name: `${app.id}-visual`, testMatch: /specs\/visual\/.*\.e2e\.ts$/, use: { app, baseURL: app.url }, snapshotPathTemplate: "{testDir}/visual-before/{arg}{ext}" }; }),
    { name: "portal", testMatch: /specs\/portal\/.*\.e2e\.ts$/, use: { baseURL: process.env.E2E_PORTAL_URL ?? "http://localhost:3004" } },
    ...APPS.flatMap((app) => {
      return [
        { name: `${app.id}-setup`, testMatch: /setup\/auth\.setup\.ts$/, use: { app, baseURL: app.url } },
        {
          name: app.id,
          dependencies: [`${app.id}-setup`],
          testMatch: [/specs\/shared\/.*\.e2e\.ts$/, new RegExp(String.raw`specs/${app.id}/.*\.e2e\.ts$`)],
          testIgnore: PRESS,
          use: { app, baseURL: app.url, storageState: app.state },
        },
      ];
    }),
    // flows that cross the apps (customer → HQ → partner → technician), each with its own browser contexts. They run last:
    // by then an app's first sign-in can be past its 30 idle minutes, so each app signs in again after the apps' specs
    ...APPS.map((app) => { return { name: `${app.id}-setup-again`, dependencies: [`${app.id}-setup`], testMatch: /setup\/auth\.setup\.ts$/, use: { app, baseURL: app.url } }; }),
    { name: "scenarios", dependencies: APPS.map((a) => `${a.id}-setup-again`), testMatch: /specs\/scenarios\/.*\.e2e\.ts$/ },
    // while the stack is upgraded (deploy/test/upgrade-test.sh, IR981)
    ...(process.env.E2E_UPGRADE ? [{ name: "upgrade", testMatch: /specs\/upgrade\/.*\.e2e\.ts$/ }] : []),
    // the presses of every button take minutes, in which the next app's sign-in would grow too old: they run last, and each signs in by itself (IR958, IR976)
    ...APPS.map((app) => { return { name: `${app.id}-press`, dependencies: [`${app.id}-setup-again`], testMatch: PRESS, use: { app, baseURL: app.url } }; }),
  ],
});
