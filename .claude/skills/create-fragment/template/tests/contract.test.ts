// The fragment's contract as a package: its id is its api's ID, every command is under it, the
// tokens are plain data, and the package pairs its halves.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID; every command is under it; agents get add, list, remove", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
  ) as { id: string }[];
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
  expect(api.AddBookmark.expose).toEqual(["agent", "mcp"]);
  expect(api.ShowBookmarks.expose).toBeUndefined();
});

test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "viewType",
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["list", "add", "remove"]);
});
