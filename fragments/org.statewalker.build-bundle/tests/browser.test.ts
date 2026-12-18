// The server bundle in a browser (statewalker/statewalker-root#859, statewalker-platform#344's
// host tests): its pipeline bundled for the browser and run in a headless Chromium page, with
// esbuild-wasm initialized from the URL the page serves its WASM at, over in-memory FilesApis.

import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runInBrowser } from "./hosts/browser.js";

const require = createRequire(import.meta.url);

test("in a browser page: bundled with esbuild-wasm, bundled again on an edit, an error reported", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const { result, errors } = await runInBrowser<any>(
    join(import.meta.dirname, "hosts", "entry-browser.ts"),
    {
      "esbuild.wasm": {
        file: require.resolve("esbuild-wasm/esbuild.wasm"),
        type: "application/wasm",
      },
    },
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  expect(result.first).toContain("hello, ");
  expect(result.second).toContain("bonjour, ");
  expect(result.problems).toEqual([
    expect.objectContaining({ path: "src/greet.ts", line: 1, severity: "error" }),
  ]);
}, 120_000);
