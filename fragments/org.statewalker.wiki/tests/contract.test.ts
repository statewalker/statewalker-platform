// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, search and the list of wikis are agents' and MCP's reads, and it carries an agent plugin.

import { contractProblems } from "@statewalker/core.kernel";
import { Search } from "@statewalker/fragment.search/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment, { INSTRUCTIONS } from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[]; access?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.wiki, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.wiki");
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id; agents get only reads", () => {
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    if ((c.expose ?? []).includes("agent")) expect(c.access).toBe("read");
  }
  expect(api.SearchWiki.expose).toEqual(["agent", "mcp"]);
  expect(api.Reindex.expose ?? []).toEqual([]);
});

test("the agent plugin names the search and the citation form", () => {
  expect(INSTRUCTIONS).toContain(api.SearchWiki.id);
  expect(INSTRUCTIONS).toContain("[[/<path>#<section>]]");
});

test("the wiki requires the search fragment, which keeps its index (statewalker-root#862)", () => {
  expect(fragment.requires?.map((t) => t.id)).toContain(Search.id);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1010)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("the fragment declares its Workflow, the background re-index, in its server part", () => {
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual([api.REINDEX_FLOW]);
});
