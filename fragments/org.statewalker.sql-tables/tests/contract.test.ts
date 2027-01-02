// The fragment's contract as a package: its id is its api's ID, every command is under it, the
// tokens are plain data.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the commands are the fragment's, and what agents have", () => {
  expect(fragment.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
  for (const c of [api.QuerySql, api.ListDatabases, api.ListTables, api.StopQueries, api.OpenSql]) {
    expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
    expect(c.access, c.id).toBe("read");
  }
  for (const c of [api.QuerySql, api.ListDatabases, api.ListTables, api.StopQueries])
    expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  for (const c of [api.SaveAnswer, api.MakeDatabase, api.ChangeDatabase]) {
    expect(c.access, c.id).toBe("write");
    expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  }
  // a view is opened for a person
  expect((api.OpenSql as { expose?: unknown }).expose).toBeUndefined();
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "adapter",
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "command",
    "command",
    "command",
    "adapter",
    "adapter",
    "command",
    "viewType",
    "viewType",
    "adapter",
    "adapter",
    "adapter",
    "adapter",
  ]);
  expect(Object.keys(fragment.server ?? {}).sort()).toEqual([
    "forget",
    "open",
    "put",
    "query",
    "save",
    "shipped",
    "stop",
    "tables",
  ]);
});
