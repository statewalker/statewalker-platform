// A module of the builders' code run in a headless Chromium page (statewalker/statewalker-
// platform#344's host tests): `entry` bundled by Rolldown for the browser (packages resolved as a
// browser does) and added to a page, whose `globalThis.result` the test reads. `routes` serve
// files the page fetches (a WASM module), at `http://builders.test/<name>`. Chromium: `$CHROME`,
// else Chrome, else Playwright's own.

import { readFileSync } from "node:fs";
import { type Browser, chromium } from "playwright-core";
import { rolldown } from "rolldown";

async function launch(): Promise<Browser> {
  if (process.env.CHROME) return chromium.launch({ executablePath: process.env.CHROME });
  return chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
}

export async function runInBrowser<T>(
  entry: string,
  routes: Record<string, { file: string; type: string }> = {},
): Promise<{ result: T; errors: string[] }> {
  const build = await rolldown({
    input: entry,
    platform: "browser",
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  const { output } = await build.generate({ format: "esm", codeSplitting: false });
  await build.close();
  // a package the bundle could not resolve stays an import, which no page can load
  const unresolved = output[0].code.match(/^import .* from "[^".][^"]*";$/m);
  if (unresolved) throw new Error(`${entry}: unresolved ${unresolved[0]}`);
  const browser = await launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    if (process.env.DEBUG_BROWSER) page.on("console", (m) => console.log("page:", m.text()));
    await page.route("http://builders.test/**", (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      const r = routes[name];
      if (!name || !r) {
        if (!name)
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>builders</title>",
          });
        return route.fulfill({ status: 404 });
      }
      return route.fulfill({ contentType: r.type, body: readFileSync(r.file) });
    });
    await page.goto("http://builders.test/");
    await page.addScriptTag({ type: "module", content: output[0].code });
    await page.waitForFunction(() => "result" in globalThis, undefined, { timeout: 60_000 });
    const result = (await page.evaluate(() => (globalThis as { result?: unknown }).result)) as T;
    return { result, errors };
  } finally {
    await browser.close();
  }
}
