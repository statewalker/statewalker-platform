// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and agents reach greet and the count.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.hello, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.hello");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id; greet and the count reach agents", () => {
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: string[] })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  expect(commands.length).toBe(5);
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(api.Greet.expose).toEqual(["agent", "mcp"]);
  expect(api.CountGreetings.expose).toEqual(["agent", "mcp"]);
  expect(api.GreetLater.expose).toEqual(["agent", "mcp"]);
  expect(api.GreetingJob.expose).toEqual(["agent", "mcp"]);
});

test("the fragment declares its Workflow greet-later, once its halves are paired (statewalker/statewalker-root#879)", () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["greet-later"]);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

// Prototype P1 (H1, H2): the tokens built by `declare(ID)` from Valibot schemas as they are equal
// those of the API before it (`commandToken(\`${ID}/…\`, { input: json(v.strictObject(…)) })`),
// kept in tests/fixtures/api-before.json, byte for byte.
test("its tokens are byte for byte those of the API before declare(ID) and core.kernel/valibot", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(JSON.stringify((api as Record<string, unknown>)[name]), name).toBe(
      JSON.stringify(value),
    );
});

// Prototype P1 (H5, H6, H8): the runtime half alone has no server part, no Workflows and no
// version; its contributions are data; the package's entries pair the halves, with its version.
test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "command",
    "viewType",
    "settingsGroup",
    "setting",
  ]);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(fragment.version).toBe(pkg.version);
  expect(Object.keys(fragment.server ?? {})).toEqual([
    "greetings",
    "greet",
    "greetLater",
    "greetingJob",
  ]);
});
