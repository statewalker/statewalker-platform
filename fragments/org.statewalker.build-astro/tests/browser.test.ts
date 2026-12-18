// Astro builds where the page is cross-origin isolated (statewalker/statewalker-root#859, its
// acceptance; statewalker-platform#344's host tests): the pipeline bundled for the browser and
// served by the devkit's page server with the application's hosting need (COOP and COEP), in a
// headless Chromium. On the isolated page, Astro's compiler gets its shared WebAssembly memory:
// a minimal site is built from its sources (packages from the npm registry) and its Worker module
// renders its page in the same page. (Chromium also creates a shared WebAssembly memory on a
// page that is not isolated; Firefox and Safari do not, which is why the need is the
// application's, served by every host.) Chromium: `$CHROME`, else Chrome, else Playwright's own.

import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePage } from "@statewalker/devkit.app-shell.node";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";

const require = createRequire(import.meta.url);
let browser: Browser | undefined;
let root = "";
const closing: { close(): void }[] = [];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "astro-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-browser.ts"),
    platform: "browser",
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  const { output } = await build.generate({ format: "esm", codeSplitting: false });
  await build.close();
  writeFileSync(join(root, "web", "entry.js"), output[0].code);
  writeFileSync(
    join(root, "web", "index.html"),
    '<!doctype html><title>astro</title><script type="module" src="/entry.js"></script>',
  );
  copyFileSync(require.resolve("esbuild-wasm/esbuild.wasm"), join(root, "web", "esbuild.wasm"));
  browser = process.env.CHROME
    ? await chromium.launch({ executablePath: process.env.CHROME })
    : await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}, 120_000);

afterAll(async () => {
  await browser?.close();
  for (const c of closing) c.close();
});

// biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
async function run(crossOriginIsolated: boolean): Promise<any> {
  // one page server per run, isolated or not
  const server = await servePage({ root, port: 0, hosting: { crossOriginIsolated } });
  closing.push(server);
  const page = await (browser as Browser).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await page.waitForFunction(() => "result" in globalThis, undefined, { timeout: 240_000 });
  const result = await page.evaluate(() => (globalThis as { result?: unknown }).result);
  expect(errors).toEqual([]);
  return result;
}

test("on a cross-origin isolated page: the site is built from its sources and renders", async () => {
  const result = await run(true);
  expect(result.error).toBeUndefined();
  expect(result.isolated).toBe(true);
  expect(result.problems).toEqual([]);
  expect(result.html).toBe("200 <!DOCTYPE html><h1>Hi from the page</h1>");
}, 300_000);
