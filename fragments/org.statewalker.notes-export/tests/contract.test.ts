// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, its tokens are plain data, its Workflow is its
// server part's, and its view's tab is its view type's (no client half).

import { contractProblems, type ViewTypeContribution } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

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
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["export"]);
  expect(fragment.client).toBeUndefined();
  const type = fragment
    .contributes?.({} as never)
    .find((c): c is ViewTypeContribution => c.kind === "viewType");
  expect(type).toMatchObject({ type: api.EXPORTS_TYPE, title: "Exports", icon: "download" });
});
