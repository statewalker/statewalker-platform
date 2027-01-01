// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and declares its title, its output and descriptions, and its runtime half stands alone.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.developer, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.developer");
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

test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; it has no server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
  expect(fragment.server).toBeUndefined();
});

test("an agent may check, and only a person opens a chat to fix", () => {
  expect(api.Check.expose).toEqual(["agent", "mcp"]);
  expect((api.Fix as { expose?: unknown }).expose).toBeUndefined();
  expect(api.Fix.tags).toEqual(["code.write", "code.fix"]);
  // a person's tool outside may make a project; no agent starts another agent
  expect(api.Make.expose).toEqual(["mcp"]);
  expect((api.ShowStart as { expose?: unknown }).expose).toBeUndefined();
});
