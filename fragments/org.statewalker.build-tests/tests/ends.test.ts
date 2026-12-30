// Each test file's Worker is ended once it answered or threw, in the way its host has: CellB's
// `dispose()`, workerd's `Symbol.dispose`.

import { writeBytes } from "@statewalker/fragment.build/builder";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test, vi } from "vitest";
import { runTest } from "../src/run.js";

test.each([
  ["dispose", true],
  ["dispose", false],
  [Symbol.dispose, true],
  [Symbol.dispose, false],
])("%s is called, whether it answers (%s)", async (name, answers) => {
  const files = new MemFilesApi();
  await writeBytes(files, "/a.test.ts", 'import { test } from "vitest";\ntest("a", () => {});\n');
  const end = vi.fn();
  const worker = {
    getEntrypoint: () => ({
      async fetch() {
        if (!answers) throw new Error("gone");
        return Response.json({ tests: [{ name: "a", state: "pass" }], ms: 1, logs: [] });
      },
    }),
    [name]: end,
  };
  const loader = { get: () => worker, load: () => worker } as never;
  const { state } = await runTest(loader, files, "a.test.ts", { npm: false });
  expect(state).toBe(answers ? "pass" : "fail");
  expect(end).toHaveBeenCalledTimes(1);
});
