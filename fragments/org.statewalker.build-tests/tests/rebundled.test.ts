// A failure's line on a host that bundles what it runs again (CellB on a server's process): the
// stacks then name that bundle, whose lines are others.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { testHost } from "@statewalker/core.host.node/testing";
import { esbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { bundleTest } from "../src/bundling.js";
import { START } from "../src/report.js";
import { moduleOf, placedBy } from "../src/run.js";

const FILES = {
  "/src/greet.ts": `// a greeting
/** Greets.
 * On three lines. */
export const greet = (name: string) => {
  // checks first
  if (!name) throw new Error("nobody");
  return \`hello
  \${name}\`;
};
`,
  "/tests/greet.test.ts": `import { greet } from "../src/greet.js";

greet("alice");

greet("");
`,
};

test.runIf(testHost === "node")(
  "a failure is at its line of the sources there too",
  async () => {
    const files = new MemFilesApi();
    for (const [path, text] of Object.entries(FILES)) await writeText(files, path, text);
    const bundle = await bundleTest(files, "tests/greet.test.ts", { npm: false });

    // as such a host does it: the module after another one, in one file
    const { transform } = await esbuild();
    const { code } = await transform(moduleOf(bundle.code), { format: "esm", target: "es2022" });
    const folder = await mkdtemp(join(tmpdir(), "rebundled-"));
    try {
      const file = join(folder, "worker.mjs");
      await writeFile(file, `const before = 1;\nfunction other() {\n  return before;\n}\n${code}`);
      const { load } = await import(/* @vite-ignore */ pathToFileURL(file).href);
      const error = await load().catch((e: Error) => e);
      expect(error.stack).not.toContain("test.js");
      const placed = await placedBy(
        bundle,
        (globalThis as Record<string, unknown>)[START] as string,
      );
      expect(placed(error.stack).slice(0, 2)).toEqual([
        { path: "src/greet.ts", line: 6, column: 20 },
        { path: "tests/greet.test.ts", line: 5, column: 1 },
      ]);
    } finally {
      await rm(folder, { recursive: true });
    }
  },
  30_000,
);
