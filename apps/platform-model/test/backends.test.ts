// The storage backends the app enables on the in-process host (scripts/run.ts node and serve
// node, test/scenario.test.ts): the host's own and the app's (src/hosts/backends.ts: S3). The
// gate of statewalker/statewalker-platform#284 found the in-process host without S3 once the host
// package stopped importing it.
import "@statewalker/core.host.node/backends";
import "../src/hosts/backends.ts";
import { readFileSync } from "node:fs";
import { filesBackends } from "@statewalker/core.app-runtime";
import { expect, test } from "vitest";

test("the in-process host has the node backend and the app's s3", () => {
  expect(filesBackends()).toEqual(expect.arrayContaining(["sqlite", "node", "s3"]));
});

test("every in-process path of the runner and the scenario imports the app's backends", () => {
  const run = readFileSync(new URL("../scripts/run.ts", import.meta.url), "utf8");
  const hostImports = run.match(/import\("@statewalker\/core\.host\.node\/backends"\)/g) ?? [];
  const appImports = run.match(/import\("\.\.\/src\/hosts\/backends\.ts"\)/g) ?? [];
  expect(appImports.length).toBe(hostImports.length);
  const scenario = readFileSync(new URL("./scenario.test.ts", import.meta.url), "utf8");
  expect(scenario).toContain('import "../src/hosts/backends.ts";');
});
