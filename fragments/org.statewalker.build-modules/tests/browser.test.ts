// The client modules in a browser (statewalker/statewalker-root#859, statewalker-platform#344's
// host tests): its pipeline bundled for the browser and run in a headless Chromium page over
// in-memory FilesApis; an edit transforms that file alone; the page imports what was built.

import { join } from "node:path";
import { expect, test } from "vitest";
import { runInBrowser } from "./hosts/browser.js";

test("in a browser page: transformed, an edit transformed alone, the modules load", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const { result, errors } = await runInBrowser<any>(
    join(import.meta.dirname, "hosts", "entry-browser.ts"),
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  expect(result.first.executed).toBe(2);
  expect(result.second.executed).toBe(1);
  expect(result.y).toBe(100);
}, 120_000);
