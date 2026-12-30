// The notebooks in a browser (statewalker/statewalker-root#859, statewalker-platform#344's host
// tests): the pipeline bundled for the browser and run in a headless Chromium page over in-memory
// FilesApis, Notebook Kit's HTML through linkedom; an edit builds that notebook alone; a built
// cell runs in the page; a bad cell is a problem.

import { join } from "node:path";
import { expect, test } from "vitest";
import { runInBrowser } from "./hosts/browser.js";

test("in a browser page: notebooks become pages, an edit built alone, a cell runs, a bad cell reported", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const { result, errors } = await runInBrowser<any>(
    join(import.meta.dirname, "hosts", "entry-browser.ts"),
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  // the edited notebook's title and its page; what reads the pages' list is not made again
  expect(result.second.executed).toBeLessThan(result.first.executed);
  expect(result.kit).toContain("const b = 1");
  expect(result.value).toBe(42);
  expect(result.problems).toEqual([
    expect.objectContaining({ path: "a.md", line: 4, severity: "error" }),
  ]);
}, 120_000);
