// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and its runs are jobs (statewalker/statewalker-root#882): its Workflow "build", the
// steps its run calls in the runtime, the server half that declares and starts it, and its start,
// which hears how its jobs end. Every command declares its title, its output and descriptions
// (statewalker/statewalker-root#1011).

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.build, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.build");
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

test('its runs are jobs: the Workflow "build", its steps in the runtime, a server half', () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["build"]);
  expect(Object.keys(fragment.steps ?? {}).sort()).toEqual(["begin", "finish", "task"]);
  expect(typeof fragment.server?.start).toBe("function");
  expect(typeof fragment.start).toBe("function");
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1011)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

// the amended declaration API (statewalker/statewalker-root#1022): the runtime half alone has no
// server part, no Workflows and no version; its contributions are data; the package pairs them
test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.bindings?.workflows).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
  expect(fragment.version).toBe("0.0.0");
});
