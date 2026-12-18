// The previewer in a browser (statewalker/statewalker-root#859, statewalker-platform#344's host
// tests): a cross-origin isolated page (the application's hosting need, served by the devkit's
// page server with COOP and COEP) frames a preview's session origin, PeerShare's session shell on
// `ps-pv-test.localhost` (COEP and CORP on it), whose ServiceWorker asks the page, which answers
// with `serveOutput`. The frame shows the output, loads its module, is isolated too, and shows a
// rebuilt file after a reload. Chromium: `$CHROME`, else Chrome, else Playwright's own.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servePage } from "@statewalker/devkit.app-shell.node";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, expect, test } from "vitest";

let browser: Browser | undefined;
const closing: { close(): void }[] = [];
afterAll(async () => {
  await browser?.close();
  for (const c of closing) c.close();
});

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

test("an isolated page frames the preview's session origin, which serves the output", async () => {
  const root = mkdtempSync(join(tmpdir(), "preview-page-"));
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
    '<!doctype html><title>page</title><script type="module" src="/entry.js"></script>',
  );
  // the session shell PeerShare's build makes (its assets' shell/)
  const shell = join(
    import.meta.dirname,
    "..",
    "node_modules",
    "@statewalker",
    "fragment.peershare",
    "src",
    "assets",
    "shell",
  );
  const server = await servePage({
    root,
    port: 0,
    hosting: { crossOriginIsolated: true },
    hosts: [{ match: /^ps-[a-z0-9-]+\.localhost$/, root: shell }],
  });
  closing.push(server);
  const port = (server.address() as AddressInfo).port;

  browser = await launch();
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => "result" in globalThis, undefined, { timeout: 60_000 });
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const result: any = await page.evaluate(() => (globalThis as { result?: unknown }).result);
  expect(result.error).toBeUndefined();
  expect(result).toEqual({ origin: `http://ps-pv-test.localhost:${port}`, isolated: true });

  const frameOf = () =>
    page.frames().find((f) => f.url().startsWith(result.origin) && !f.url().includes("relay"));
  await page.waitForFunction(() => true);
  let frame = frameOf();
  expect(frame).toBeDefined();
  await frame?.waitForSelector("#v");
  expect(await frame?.textContent("#v")).toBe("one");
  // its module ran, inside an isolated frame
  await frame?.waitForFunction(() => document.body.dataset.isolated !== undefined);
  expect(await frame?.evaluate(() => document.body.dataset.isolated)).toBe("true");

  await page.evaluate(() => (globalThis as unknown as { rebuild(): Promise<void> }).rebuild());
  frame = frameOf();
  await frame?.waitForSelector("#v");
  expect(await frame?.textContent("#v")).toBe("two");
  expect(errors).toEqual([]);
}, 120_000);
