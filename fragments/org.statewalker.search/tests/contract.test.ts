// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, search and status are agents' and MCP's reads, reindex is not exposed.

import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { ReadDocument } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { GUIDE, GUIDE_TOOLS } from "../src/guide.js";
import fragment from "../src/index.js";
import before from "./fixtures/api-before.json" with { type: "json" };

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[]; access?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.search, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.search");
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id; agents write only a project's choice of index", () => {
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    if ((c.expose ?? []).includes("agent"))
      expect(c.access, String(c.id)).toBe(/-index$/.test(String(c.id)) ? "write" : "read");
  }
  for (const token of [
    api.Search,
    api.FindSimilar,
    api.SearchPattern,
    api.Status,
    api.Unread,
    api.Reindex,
    api.GetBlock,
  ])
    expect(token.expose, token.id).toEqual(["agent", "mcp"]);
});

test("a command that agents may ask for says what it does and which group it is of", () => {
  for (const token of [
    api.Search,
    api.FindSimilar,
    api.SearchPattern,
    api.Status,
    api.Unread,
    api.Reindex,
    api.GetBlock,
    api.FindCommands,
    api.CreateIndex,
    api.UpdateIndex,
    api.RemoveIndex,
  ]) {
    expect(token.description, token.id).toBeTruthy();
    expect(token.categories, token.id).toHaveLength(1);
    expect(token.tags?.length, token.id).toBeGreaterThan(0);
  }
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1009)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the folder commands declare nothing-there, its message naming no URI", () => {
  for (const token of [api.Search, api.FindSimilar, api.SearchPattern, api.Status, api.Reindex])
    expect(token.errors?.["nothing-there"]?.description).toBe("Nothing to search there");
});

test("the search view's opener keeps its menu item (View, with the files, the search icon)", () => {
  const show = fragment.contributes?.find(
    (c) => c.kind === "command" && c.id === api.ShowSearch.id,
  ) as { title?: string; menus?: unknown[] } | undefined;
  expect(show?.title).toBe("Search");
  expect(show?.menus).toEqual([
    {
      kind: "menu",
      command: api.ShowSearch.id,
      menu: "view",
      group: "files",
      order: 3,
      icon: "search",
      title: "Search",
      key: "Ctrl+Shift+F",
    },
  ]);
});

// The amended declaration API (statewalker/statewalker-root#1020): the tokens built by
// `declare(ID)` from core.sdk's schemas equal those of the Valibot API before it, kept in
// tests/fixtures/api-before.json.
test("its tokens are those of the API before declare(ID) and core.sdk's schemas", () => {
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify((api as Record<string, unknown>)[name])), name).toEqual(value);
});

test("the runtime half stands alone: no server part, no version; its contributions are data", () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(0);
});

test("the guide's tools are commands there are", () => {
  expect(GUIDE_TOOLS).toEqual([
    api.Search.id,
    api.SearchPattern.id,
    api.GetBlock.id,
    ReadDocument.id,
  ]);
  for (const id of GUIDE_TOOLS) expect(GUIDE).toContain(id);
});
