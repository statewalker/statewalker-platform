// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, its tokens are plain data, its Workflow is its
// server part's, its view's tab is its view type's (no client half), and the package pairs its
// runtime half with its server part.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type ViewTypeContribution,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.notes-export, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.notes-export");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBe(4);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its Workflow export is its server part's; no client half: the Exports tab is the view type's", () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["export"]);
  expect(fragment.client).toBeUndefined();
  const type = fragment
    .contributes?.({} as never)
    .find((c): c is ViewTypeContribution => c.kind === "viewType");
  expect(type).toMatchObject({ type: api.EXPORTS_TYPE, title: "Exports", icon: "download" });
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "viewType",
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["list", "add", "exportJob"]);
});
