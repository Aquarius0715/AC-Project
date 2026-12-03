// E2E screen coverage (IR932), the suite's global teardown: each app's screens are its Next.js pages (every
// app/**/page.tsx, route groups left out, the catch-all not-found page not counted); a screen is covered when a page of
// the run loaded a URL of that route (fixtures/visits.ts). One line per app goes to the log, where
// scripts/test_checklist.py reads it; screens.json and controls.json (each control an app showed, and whether a spec
// operated it, IR933) go to test-results/e2e-coverage, which CI keeps as an artifact.
import fs from "node:fs";
import path from "node:path";
import { APPS } from "./apps";
import { VISITS_DIR } from "./visits";
import { controlReport } from "./controls";

/** The screen of the controls of an app's frame (sidebar, header): they are the same on every screen. */
export const FRAME = "(the app's frame: sidebar and header)";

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

const lines = (prefix: string, suffix: string): string[] => (fs.existsSync(VISITS_DIR) ? fs.readdirSync(VISITS_DIR).filter((f) => f.startsWith(prefix) && f.endsWith(suffix))
    .flatMap((f) => fs.readFileSync(path.join(VISITS_DIR, f), "utf8").split("\n")).filter(Boolean) : []);

const urlOf = (u: string): URL[] => { try { return [new URL(u)]; } catch { return []; } };

const escaped = (s: string) => s.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

// The display texts: the English keys of the dictionaries (a context prefix such as "campaign::" left out).
const KEYS = fs.readFileSync(path.resolve(__dirname, "../../shared/lib/i18n-ms.ts"), "utf8").matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)
  .map((m) => m[1] ?? "")
  .map((key) => key.replaceAll(String.raw`\"`, '"').replace(/^[\w-]+::/, ""))
  .toArray();
const TEXTS = new Set(KEYS.filter((key) => !/\{\w+\}/.test(key)));

// The texts that name something ({name}, {n}): a control named from one ("Rename {name}") is one control, whichever row
// it belongs to. A key needs three letters of its own to count.
const TEMPLATES = KEYS.filter((key) => /\{\w+\}/.test(key))
  .map((key) => ({ key, literal: key.replaceAll(/\{\w+\}/g, "").replaceAll(/\W/g, "").length, pattern: new RegExp(`^${key.split(/\{\w+\}/).map((part) => escaped(part)).join(".+")}$`, "s") }))
  .filter((t) => t.literal >= 3)
  .toSorted((a, b) => b.literal - a.literal);

/** The name of the controls that a screen names by its data (a unit, a device, a job): one control per screen and kind. */
export const DATA_NAMED = "(a name from data, such as a row of a list)";

// A control's name without the run's data: its display text (a text and its count, "Alerts 3", is the text), the key of
// the text it was made from, or DATA_NAMED when its name is none of them.
const shownName = (name: string) => {
  const bare = name.replace(/[\s\d#()·]+$/u, "");
  if (TEXTS.has(name)) return name;
  if (TEXTS.has(bare)) return bare;
  return TEMPLATES.find((t) => t.pattern.test(name))?.key ?? DATA_NAMED;
};

/** Only the English pages count: the language specs show the same controls again in Malay, Indonesian and Japanese. */
const isEnglish = (lang: string) => lang === "" || lang.startsWith("en");

interface Control { screen: string; role: string; name: string; used: boolean }

/** The controls an app showed, per screen (FRAME for its sidebar and header), and whether a spec operated each. */
function controlsOf(origin: string, all: Route[]): Control[] {
  const found = new Map<string, Control>();
  for (const line of lines("controls-", ".jsonl")) {
    const parsed: unknown = JSON.parse(line);
    const report = controlReport.safeParse(parsed);
    if (!report.success) continue;
    const url = urlOf(report.data.url)[0];
    if (url?.origin !== origin) continue;
    const route = all.find((r) => r.pattern.test(url.pathname));
    if (!route || !isEnglish(report.data.lang)) continue; // not one of the app's screens (the not-found page), or translated
    for (const c of report.data.items) {
      const control = { screen: c.frame ? FRAME : route.path, role: c.role, name: shownName(c.name), used: report.data.kind === "used" };
      if (control.name === "") continue; // a control without a name is an accessibility finding, not a control to count
      const k = `${control.screen}\0${control.role}\0${control.name}`;
      const known = found.get(k);
      found.set(k, { ...control, used: control.used || (known?.used ?? false) });
    }
  }
  return found.values().toArray().toSorted((a, b) => `${a.screen} ${a.role} ${a.name}`.localeCompare(`${b.screen} ${b.role} ${b.name}`));
}

const pct = (n: number, of: number) => `${String(n)}/${String(of)} (${String(of ? Math.round((1000 * n) / of) / 10 : 100)}%)`;

export default function screenCoverage() {
  const urls = lines("", ".txt").flatMap((u) => urlOf(u));
  if (urls.length === 0) return; // a run that opened no page (--list, a filter that matched nothing)
  const out = path.resolve(__dirname, "../test-results/e2e-coverage");
  fs.mkdirSync(out, { recursive: true });
  const screens = [], controls = [];
  for (const app of APPS) {
    const origin = new URL(app.url).origin;
    const paths = new Set(urls.filter((u) => u.origin === origin).map((u) => u.pathname));
    const all = routes(app.id);
    const missed = all.filter((r) => [...paths].every((p) => !r.pattern.test(p))).map((r) => r.path);
    screens.push({ app: app.id, screens: all.length, covered: all.length - missed.length, missed });
    const shown = controlsOf(origin, all);
    controls.push(...shown.map((c) => ({ app: app.id, ...c })));
    const used = shown.filter((c) => c.used).length;
    const notOpened = missed.length > 0 ? ` not opened: ${missed.join(", ")}` : "";
    process.stdout.write(`E2E screens ${app.id}: ${pct(all.length - missed.length, all.length)}${notOpened}\n`);
    process.stdout.write(`E2E controls ${app.id}: ${pct(used, shown.length)}\n`);
  }
  fs.writeFileSync(path.join(out, "screens.json"), `${JSON.stringify(screens, null, 2)}\n`);
  fs.writeFileSync(path.join(out, "controls.json"), `${JSON.stringify(controls, null, 2)}\n`);
}
