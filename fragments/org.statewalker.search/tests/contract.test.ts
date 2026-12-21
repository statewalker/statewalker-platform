// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, search and status are agents' and MCP's reads, reindex is not exposed.

import { readFileSync } from "node:fs";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[]; access?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.search, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.search");
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id; agents get only reads", () => {
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    if ((c.expose ?? []).includes("agent")) expect(c.access).toBe("read");
  }
  expect(api.Search.expose).toEqual(["agent", "mcp"]);
  expect(api.Status.expose).toEqual(["agent", "mcp"]);
  expect(api.Reindex.expose ?? []).toEqual([]);
  expect(api.GetBlock.expose ?? []).toEqual([]);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1009)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the folder commands declare nothing-there, its message naming no URI", () => {
  for (const token of [api.Search, api.Status, api.Reindex])
    expect(token.errors?.["nothing-there"]?.description).toBe("Nothing to search there");
});

test("the search view's opener keeps its menu item (View, group 5, the search icon)", () => {
  const show = fragment
    .contributes?.({} as never)
    ?.find((c) => c.kind === "command" && c.id === api.ShowSearch.id) as
    | { title?: string; menus?: unknown[] }
    | undefined;
  expect(show?.title).toBe("Search");
  expect(show?.menus).toEqual([
    {
      kind: "menu",
      command: api.ShowSearch.id,
      menu: "view",
      group: "5",
      icon: "search",
      title: "Search",
    },
  ]);
});

// The amended declaration API (statewalker/statewalker-root#1020): the tokens built by
// `declare(ID)` from the kernel's schemas equal those of the Valibot API before it, kept in
// tests/fixtures/api-before.json.
test("its tokens are those of the API before declare(ID) and the kernel's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify((api as Record<string, unknown>)[name])), name).toEqual(value);
});

test("the runtime half stands alone: no server part, no version; its contributions are data", () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(0);
});
