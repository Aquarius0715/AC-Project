// The controls a run shows and operates (E2E control coverage, IR933): a script in every page of the suite's browser
// contexts reports the controls on the screen (buttons, links, form fields, tabs, menu items, switches) after each
// change of the page, and each control a spec clicks, types into or changes. The global teardown (./screens.ts) groups
// them per app and screen; a control of the app frame (skip link, sidebar, header) counts once for the whole app.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { BrowserContext } from "@playwright/test";

const BINDING = "__e2eControls";

/** One line of controls-<pid>.jsonl: what a page reported. */
export const controlReport = z.object({
  kind: z.enum(["seen", "used"]),
  url: z.string(),
  lang: z.string(),
  items: z.array(z.object({ role: z.string(), name: z.string(), frame: z.boolean() })).max(2000),
});

const record = (directory: string, payload: unknown) => {
  const report = controlReport.safeParse(payload);
  if (!report.success) return; // a page cannot break the run by what it reports
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(path.join(directory, `controls-${String(process.pid)}.jsonl`), `${JSON.stringify(report.data)}\n`);
};

/** Runs in each page, before the app's own scripts: it reads the page and never changes it. */
function reportControls(binding: string) {
  if (frameElement !== null) return; // the page itself, not a frame in it
  const send = (kind: "seen" | "used", items: { role: string; name: string; frame: boolean }[]) => {
    const call: unknown = Reflect.get(globalThis, binding);
    // eslint-disable-next-line unicorn/consistent-function-scoping -- addInitScript sends this function as text: its helpers live inside it
    const callable = (c: unknown): c is (report: unknown) => Promise<void> => typeof c === "function"; // Playwright's binding
    if (callable(call)) void call({ kind, items, lang: document.documentElement.lang, url: location.href }).catch(() => { /* the page went away */ });
  };
  const SELECTOR = [
    "button", "a[href]", "input:not([type=hidden])", "select", "textarea", "summary",
    '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]', '[role="checkbox"]', '[role="switch"]', '[role="radio"]', '[role="combobox"]', '[role="option"]',
  ].join(", ");
  // eslint-disable-next-line unicorn/consistent-function-scoping -- addInitScript sends this function as text: its helpers live inside it
  const text = (s: string | null | undefined) => (s ?? "").replaceAll(/\s+/g, " ").trim();
  const nameOf = (el: Element): string => {
    const labelled = el.getAttribute("aria-labelledby");
    const byId = labelled ? text(labelled.split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ")) : "";
    const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el : null;
    const label = field?.labels?.[0] ? text(field.labels[0].textContent) : "";
    const own = text(el.textContent);
    const name = text(el.getAttribute("aria-label")) || byId || label || own || text(el.getAttribute("title")) || text(el.getAttribute("placeholder")) || text(el.getAttribute("name"));
    return name.slice(0, 80);
  };
  // eslint-disable-next-line unicorn/consistent-function-scoping -- addInitScript sends this function as text: its helpers live inside it
  const roleOf = (el: Element): string => {
    const role = el.getAttribute("role");
    if (role) return role;
    if (el instanceof HTMLAnchorElement) return "link";
    if (el instanceof HTMLSelectElement) return "combobox";
    if (el instanceof HTMLTextAreaElement) return "textbox";
    if (el instanceof HTMLInputElement) return ({ checkbox: "checkbox", radio: "radio", submit: "button", button: "button", reset: "button", file: "file" } as Record<string, string>)[el.type] ?? "textbox";
    return el.tagName === "SUMMARY" ? "summary" : "button";
  };
  const item = (el: Element) => ({ role: roleOf(el), name: nameOf(el), frame: el.closest('aside, header, [role="banner"], a[href="#main"]') !== null }); // the skip link stands before them
  // eslint-disable-next-line unicorn/consistent-function-scoping -- addInitScript sends this function as text: its helpers live inside it
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inventory = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { send("seen", [...document.querySelectorAll(SELECTOR)].filter((el) => shown(el)).map((el) => item(el))); }, 400);
  };
  const operated = (e: Event) => {
    const el = e.target instanceof Element ? e.target.closest(SELECTOR) : null;
    // Playwright sets a list's choice, a date and a file itself, and its events for them are not the browser's own; a
    // click that is not may be the app's code
    if (el && (e.isTrusted || e.type !== "click")) send("used", [item(el)]);
  };
  for (const type of ["click", "input", "change"]) document.addEventListener(type, operated, { capture: true });
  const start = () => {
    inventory();
    new MutationObserver(inventory).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "hidden", "open", "data-state"] });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}

/** Reports the controls of every page of the context, now and later, into the directory of the run's visits. */
export async function watchControls(context: BrowserContext, directory: string) {
  await context.exposeBinding(BINDING, (_source, payload: unknown) => { record(directory, payload); });
  await context.addInitScript(reportControls, BINDING);
}
