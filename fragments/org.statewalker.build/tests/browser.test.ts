// The build engine's core in a browser (statewalker/statewalker-root#859, statewalker-platform
// #344's host tests): bundled for the browser and run in a headless Chromium page over in-memory
// FilesApis, as a page or CellB's browser host keeps a project and a builder's state. Built,
// built again for one edit only, a problem reported, and a fresh engine over the same state that
// runs nothing.

import { join } from "node:path";
import { expect, test } from "vitest";
import { runInBrowser } from "./hosts/browser.js";

test("in a browser page: built, an edit built alone, a problem, the state resumed", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the page's JSON answer
  const { result, errors } = await runInBrowser<any>(
    join(import.meta.dirname, "hosts", "entry-browser.ts"),
  );
  expect(errors).toEqual([]);
  expect(result.error).toBeUndefined();
  expect(result.built).toEqual({ a: "ONE\n", b: "TWO\n" });
  expect(result.runs).toEqual({ "a.txt": 2, "b.txt": 1 });
  expect(result.problems).toEqual([
    expect.objectContaining({ path: "a.txt", line: 1, column: 4, message: "an ERROR" }),
  ]);
  expect(result.third).toEqual(expect.objectContaining({ executed: 0 }));
}, 120_000);
