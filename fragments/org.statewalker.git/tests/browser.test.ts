// The git fragment's repository code in a browser (statewalker/statewalker-root#858): bundled by
// Rolldown for the browser (packages resolved as a browser does) and run in a headless Chromium
// page over an in-memory FilesApi, as a page or CellB's browser host keeps a project. The `.git`
// it writes is handed to the git CLI, which reads the same history and finds it whole. Chromium:
// `$CHROME`, else Chrome (on GitHub's runners), else Playwright's own.

import { Buffer } from "node:buffer";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, expect, test } from "vitest";
import { git } from "./cli.js";

let browser: Browser | undefined;
afterAll(async () => {
  await browser?.close();
});

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

test("in a browser page: a repository made, committed and read; the git CLI agrees", async () => {
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-browser.ts"),
    platform: "browser",
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  const { output } = await build.generate({ format: "esm", inlineDynamicImports: true });
  await build.close();
  browser = await launch();
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setContent("<!doctype html><title>git</title>");
  await page.addScriptTag({ type: "module", content: output[0].code });
  await page.waitForFunction(() => "gitResult" in globalThis, undefined, { timeout: 30_000 });
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const result: any = await page.evaluate(() => (globalThis as { gitResult?: unknown }).gitResult);
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();

  expect(result.before.entries).toEqual([
    { path: "a.txt", state: "untracked", unstaged: "?" },
    { path: "docs/", state: "untracked", unstaged: "?" },
  ]);
  expect(result.after).toMatchObject({ branch: "main", clean: true, head: result.ids[0] });
  expect(result.log.map((c: { id: string }) => c.id)).toEqual(result.ids);
  expect(result.checkpointClean).toBe(true);
  expect(result.untouched).toBe(true);

  // the page's .git on disk: the CLI reads the same history, and finds it whole
  const dir = mkdtempSync(join(tmpdir(), "git-browser-"));
  for (const [path, data] of Object.entries(result.dotGit as Record<string, string>)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), Buffer.from(data, "base64"));
  }
  expect(git(dir, "log", "--format=%H %s").trim().split("\n")).toEqual([
    `${result.ids[0]} second`,
    `${result.ids[1]} first`,
  ]);
  git(dir, "fsck", "--strict");
  git(dir, "checkout", "-q", "--", ".");
  expect(git(dir, "show", "HEAD:a.txt")).toBe("one\ntwo\n");
  expect(git(dir, "status", "--porcelain")).toBe("");
}, 120_000);
