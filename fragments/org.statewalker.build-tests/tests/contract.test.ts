// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and declares its title, its output and descriptions, and its runtime half stands alone.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.build-tests, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.build-tests");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1011)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
  expect(fragment.version).toBe("0.0.0");
});

test.each([
  ["tests/sum.test.ts", true],
  ["src/deep/panel.spec.tsx", true],
  ["a.test.mjs", true],
  ["src/test.ts", false],
  ["tests/helper.ts", false],
  ["src/latest.ts", false],
])("%s holds tests: %s", (path, holds) => {
  expect(api.isTestFile(path)).toBe(holds);
});
