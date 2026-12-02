// E2E screen coverage (IR932), the suite's global teardown: each app's screens are its Next.js pages (every
// app/**/page.tsx, route groups left out, the catch-all not-found page not counted); a screen is covered when a page of
// the run loaded a URL of that route (fixtures/visits.ts). One line per app goes to the log, where
// scripts/test_checklist.py reads it, and screen-coverage.json next to the run's results.
import fs from "node:fs";
import path from "node:path";
import { APPS } from "./apps";
import { VISITS_DIR } from "./visits";

const WEB = path.resolve(__dirname, "../..");

interface Route { path: string; pattern: RegExp }

const pages = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((e): string[] => {
    const full = path.join(directory, e.name);
    if (e.isDirectory()) return e.name.startsWith("_") ? [] : pages(full); // _components and _lib are private folders
    return e.name === "page.tsx" ? [full] : [];
  });

/** The route of each page of an app, with the pattern its URLs' paths match. */
export const routes = (app: string): Route[] => {
  const root = path.join(WEB, app, "app");
  return pages(root)
    .map((file) => path.relative(root, path.dirname(file)).split(path.sep).filter((s) => s !== "" && !/^\(.*\)$/.test(s)))
    .filter((segments) => segments.every((s) => !s.startsWith("[...") && !s.startsWith("[[...")))
    .map((segments) => {
      const body = segments.map((s) => (/^\[.+\]$/.test(s) ? "[^/]+" : s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`))).join("/");
      return { path: `/${segments.join("/")}`, pattern: new RegExp(`^/${body}/?$`) };
    })
    .toSorted((a, b) => a.path.localeCompare(b.path));
};

const visited = (): URL[] => {
  if (!fs.existsSync(VISITS_DIR)) return [];
  return fs.readdirSync(VISITS_DIR).flatMap((f) => fs.readFileSync(path.join(VISITS_DIR, f), "utf8").split("\n"))
    .filter(Boolean)
    .flatMap((u) => { try { return [new URL(u)]; } catch { return []; } });
};

export default function screenCoverage() {
  const urls = visited();
  const report = APPS.map((app) => {
    const origin = new URL(app.url).origin;
    const paths = new Set(urls.filter((u) => u.origin === origin).map((u) => u.pathname));
    const all = routes(app.id);
    const missed = all.filter((r) => [...paths].every((p) => !r.pattern.test(p))).map((r) => r.path);
    return { app: app.id, screens: all.length, covered: all.length - missed.length, missed };
  });
  if (urls.length === 0) return; // a run that opened no page (--list, a filter that matched nothing)
  for (const r of report) {
    const pct = r.screens ? Math.round((1000 * r.covered) / r.screens) / 10 : 100;
    const missed = r.missed.length > 0 ? ` not opened: ${r.missed.join(", ")}` : "";
    process.stdout.write(`E2E screens ${r.app}: ${String(r.covered)}/${String(r.screens)} (${String(pct)}%)${missed}\n`);
  }
  fs.writeFileSync(path.resolve(__dirname, "../test-results/screen-coverage.json"), `${JSON.stringify(report, null, 2)}\n`);
}
