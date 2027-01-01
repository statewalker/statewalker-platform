// What the page shows while the application opens, in the HTML every application's page has: there
// before any script of the application, in the colours and words the page kept the last time.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hideOpening, isOpening, keepOpening } from "../../src/shell/opening.js";

const APPS = join(import.meta.dirname, "../../../../apps");
const pageOf = (app: string) => readFileSync(join(APPS, app, "web/index.html"), "utf8");
const words = { opening: "Ouverture…", slow: "Encore un peu…", failed: "Échec" };

/** Puts the page's body here and runs its own script, as a browser does. */
function open() {
  const html = new DOMParser().parseFromString(pageOf("template"), "text/html");
  const script = html.querySelector("body script:not([src])")?.textContent ?? "";
  for (const el of html.querySelectorAll("script, link")) el.remove();
  document.body.innerHTML = html.body.innerHTML;
  new Function(script)();
  return document.querySelector("[data-opening]") as HTMLElement;
}
const root = () => document.getElementById("root") as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("style");
});

it("is the same in every application, with its own name, before its styles and its script", () => {
  const body = (app: string) => {
    const html = pageOf(app);
    const title = /<title>(.*)<\/title>/.exec(html)?.[1];
    expect(html, app).toContain(`<strong dir="auto">${title}</strong>`);
    expect(html.indexOf("data-opening role"), app).toBeLessThan(html.indexOf("app.css"));
    return html.slice(html.indexOf("<style>")).replace(`>${title}<`, "><");
  };
  const apps = readdirSync(APPS, { withFileTypes: true }).filter((e) => e.isDirectory());
  expect(apps.length).toBeGreaterThan(5);
  for (const { name } of apps) expect(body(name), name).toBe(body("template"));
});

it("says that it opens, and after some seconds that it still does", () => {
  const box = open();
  expect(box.textContent).toMatch(/Template\s+Opening…/);
  vi.advanceTimersByTime(8000);
  expect(box.textContent).toContain("Still opening");
});

it("says so when the application's script does not load", () => {
  const box = open();
  (window as unknown as { openingFailed(): void }).openingFailed();
  vi.advanceTimersByTime(8000);
  expect(box.textContent).toContain("could not be loaded");
  expect(box.dataset.opening).toBe("failed");
});

it("opens the next time in the colours and the language the page was drawn in", () => {
  document.documentElement.style.cssText = "--background: #111; --foreground: #eee; --primary: red";
  keepOpening(words);
  const box = open();
  expect(box.textContent).toContain("Ouverture…");
  expect(box.style.getPropertyValue("--page")).toBe("#111");
  vi.advanceTimersByTime(8000);
  expect(box.textContent).toContain("Encore un peu…");
});

it("is nothing of the page's own: a failure may take its place, the sign-in hides it", () => {
  const box = open();
  expect(isOpening(root())).toBe(true);
  hideOpening(true);
  expect(box.hidden).toBe(true);
  hideOpening(false);
  expect(box.hidden).toBe(false);
  root().innerHTML = "<main></main>";
  expect(isOpening(root())).toBe(false);
});
