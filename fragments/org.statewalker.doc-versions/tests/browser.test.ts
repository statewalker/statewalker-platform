// The versions' code in a browser (statewalker/statewalker-root#863): bundled by Rolldown for the
// browser (packages resolved as a browser does) and run in a headless Chromium page over an
// in-memory FilesApi, as CellB's browser host keeps a fragment's instance. The repository it
// writes is handed to the git CLI, which reads the same versions (git's own layout) and finds it
// whole. Chromium: `$CHROME`, else Chrome, else Playwright's own.

import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";
import { afterAll, expect, test } from "vitest";

let browser: Browser | undefined;
afterAll(async () => {
  await browser?.close();
});

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

/** The git CLI on a bare repository, with no user or system configuration. */
const git = (gitDir: string, ...args: string[]) =>
  execFileSync("git", ["--git-dir", gitDir, ...args], {
    env: { PATH: process.env.PATH ?? "", GIT_CONFIG_NOSYSTEM: "1", HOME: gitDir },
    stdio: ["ignore", "pipe", "pipe"],
  }).toString();

test("in a browser page: versions saved, compared and rebuilt; the git CLI agrees", async () => {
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
  await page.setContent("<!doctype html><title>versions</title>");
  await page.addScriptTag({ type: "module", content: output[0].code });
  await page.waitForFunction(() => "versionsResult" in globalThis, undefined, { timeout: 30_000 });
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const result: any = await page.evaluate(
    () => (globalThis as { versionsResult?: unknown }).versionsResult,
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  expect(result.again).toEqual({ id: result.ids[1], number: 1, taken: false });
  expect(result.changes).toEqual([
    { path: "word/document.xml", change: "modified", before: 52, after: 58 },
    { path: "word/media/image1.png", change: "added", after: 4 },
  ]);
  expect(result.diff).toContain("+<w:t>Hello again</w:t>");
  expect(result.rebuiltSame).toBe(true);

  // the page's repository on disk: the CLI reads the same versions, and finds it whole
  const dir = mkdtempSync(join(tmpdir(), "doc-versions-browser-"));
  for (const [path, data] of Object.entries(result.repo as Record<string, string>)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), Buffer.from(data, "base64"));
  }
  // a ref per version, `versions` (HEAD) the newest
  expect(
    git(dir, "for-each-ref", "--format=%(objectname) %(refname)", "refs/versions/")
      .trim()
      .split("\n"),
  ).toEqual([`${result.ids[1]} refs/versions/00000001`, `${result.ids[0]} refs/versions/00000002`]);
  expect(git(dir, "log", "--format=%H %s", "versions").trim()).toBe(`${result.ids[0]} second`);
  git(dir, "fsck", "--strict");
  expect(git(dir, "show", "refs/versions/00000001:word/document.xml")).toBe(
    "<w:document><w:p><w:t>Hello</w:t></w:p></w:document>",
  );
  expect(git(dir, "ls-tree", "-r", "--name-only", "versions").trim().split("\n")).toEqual([
    "[Content_Types].xml",
    "word/document.xml",
    "word/media/image1.png",
  ]);
}, 120_000);
