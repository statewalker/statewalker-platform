// The search fragment's server half in a browser (statewalker/statewalker-root#862): bundled by
// Rolldown for the browser (packages resolved as a browser does) and run in a headless Chromium
// page, in a fragment instance over sqlite-wasm, the SQLite CellB's browser host keeps an
// instance's Durable Object in: the index filled, searched as two members (one may not see
// `secret/`), and found again by a new instance over the same storage. Chromium: `$CHROME`, else
// Chrome (on GitHub's runners), else Playwright's own.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, expect, test } from "vitest";

const require = createRequire(import.meta.url);
let browser: Browser | undefined;
afterAll(async () => {
  await browser?.close();
});

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

test("in a browser page: an instance's index on sqlite-wasm, searched per caller, kept", async () => {
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-browser.ts"),
    platform: "browser",
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  const { output } = await build.generate({ format: "esm", inlineDynamicImports: true });
  await build.close();
  const wasm = readFileSync(require.resolve("@sqlite.org/sqlite-wasm/sqlite3.wasm"));
  browser = await launch();
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // one origin serving the page, the bundle and sqlite's wasm beside it
  await page.route("http://search.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/main.js")
      return route.fulfill({ contentType: "text/javascript", body: output[0].code });
    if (path.endsWith(".wasm"))
      return route.fulfill({ contentType: "application/wasm", body: wasm });
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><title>search</title><script type="module" src="/main.js"></script>',
    });
  });
  await page.goto("http://search.test/");
  await page.waitForFunction(() => "searchResult" in globalThis, undefined, { timeout: 30_000 });
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const result: any = await page.evaluate(
    () => (globalThis as { searchResult?: unknown }).searchResult,
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  const uris = (hits: { uri: string }[]) => hits.map((h) => h.uri).sort();
  expect(uris(result.alice)).toEqual([
    "resource://notes/guide/setup.md",
    "resource://notes/secret/plan.md",
  ]);
  expect(uris(result.bob)).toEqual(["resource://notes/guide/setup.md"]);
  expect(result.parts.map((h: Partial<Record<string, unknown>>) => [h.uri, h.by])).toEqual([
    ["resource://notes/guide/setup.md", ["parts"]],
  ]);
  expect(result.alice.find((h: { key: string }) => h.key === "vector-index")).toMatchObject({
    title: "Vector index",
    startLine: 4,
  });
  expect(result.again[0]).toMatchObject({
    path: "guide/setup.md",
    key: "vector-index",
    text: "The vector index persists embeddings.",
  });
  // the index's tables beside the instance's kv
  expect(result.tables).toContain("kv");
  expect(result.tables.some((t: string) => t.endsWith("_text_fts"))).toBe(true);
}, 120_000);
