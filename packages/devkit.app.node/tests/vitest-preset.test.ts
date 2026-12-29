// The Vitest preset (src/vitest/), run as a fragment's own `vitest run` over a small fragment
// (fixtures/preset-fragment/): the same test files pass on Node, inside workerd from the sources,
// and inside workerd from the built archive. What they check is theirs.

import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { fragmentConfig } from "../src/vitest/index.js";
import { watchedFragment } from "../src/vitest/workspace-sources.js";

const root = fileURLToPath(new URL("./fixtures/preset-fragment/", import.meta.url));
const vitest = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));

interface Report {
  success: boolean;
  numPassedTests: number;
  testResults: {
    name: string;
    message: string;
    assertionResults: { status: string; failureMessages: string[] }[];
  }[];
}

test("one line of configuration runs the same test files on the three projects", async () => {
  const folder = mkdtempSync(join(tmpdir(), "vitest-preset-"));
  const file = join(folder, "report.json");
  const out = await new Promise<string>((resolve) => {
    execFile(
      process.execPath,
      [vitest, "run", "--reporter=json", `--outputFile=${file}`],
      // its own run, not a worker of this one
      {
        cwd: root,
        env: { ...process.env, VITEST: undefined, NODE_ENV: "test" },
        maxBuffer: 1 << 26,
      },
      (_error, stdout, stderr) => resolve(stdout + stderr),
    );
  });
  expect(existsSync(file), out).toBe(true);
  const report = JSON.parse(readFileSync(file, "utf8")) as Report;
  rmSync(folder, { recursive: true });
  const failures = report.testResults.flatMap((f) => [
    ...(f.message ? [`${f.name}: ${f.message}`] : []),
    ...f.assertionResults.flatMap((a) => a.failureMessages),
  ]);
  expect(failures).toEqual([]);
  expect(report.success).toBe(true);
  // two files on three projects
  expect(report.testResults.length).toBe(6);
  expect(report.numPassedTests).toBe(21);
}, 120_000);

// Installed from npm, core.host.node is left to Node by Vitest, and Node does not find `./api.js`
// in `api.ts`: linked in this workspace, it hides that
test("on Node, Vitest runs core.host.node itself, beside what the fragment inlines", async () => {
  const inlineOf = async (inline?: true | string[]) => {
    const node = inline && { server: { deps: { inline } } };
    const { test } = await fragmentConfig(new URL("vitest.config.ts", `file://${root}`).href, {
      node,
    });
    const projects = (test?.projects ?? []) as {
      test: { server: { deps: { inline: true | (string | RegExp)[] } } };
    }[];
    return projects[0]?.test.server.deps.inline;
  };
  expect(await inlineOf()).toEqual([/@statewalker\/core\.host\.node/]);
  expect(await inlineOf(["mine"])).toEqual([/@statewalker\/core\.host\.node/, "mine"]);
  expect(await inlineOf(true)).toBe(true);
});

// Vitest reruns the test files that import an edited module, as Vite sees their imports
test("a test of `fragmentPackage` imports both halves of its fragment, so an edit reruns it", () => {
  const { transform } = watchedFragment(root) as {
    transform: (code: string, id: string) => { code: string } | null;
  };
  const file = `${root}tests/a.test.ts`;
  const out = transform('await fragmentPackage(new URL("..", import.meta.url));', file);
  expect(out?.code).toContain(`import("${root}src/index.ts")`);
  expect(out?.code).toContain(`import("${root}src/server.ts")`);
  expect(transform("test()", file)).toBeNull();
});
