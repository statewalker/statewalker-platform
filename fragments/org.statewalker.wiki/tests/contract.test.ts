// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, search and the list of wikis are agents' and MCP's reads, and it carries an agent plugin.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.kernel";
import { Search } from "@statewalker/fragment.search/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf, { INSTRUCTIONS } from "../src/index.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const fragment = await fragmentPackage(new URL("..", import.meta.url));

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

test("the fragment declares its Workflow, the background re-index, in its server part, under its recorded name", () => {
  // a Workflow's name is its identity: running jobs and instances store it, so a rename fails here
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["reindex"]);
  expect(api.REINDEX_FLOW).toBe("reindex");
});

// The amended declaration API (statewalker/statewalker-root#1021): the runtime half carries no
// version (its package's, paired by the host) and no server part, and declares its contributions
// as data; its tokens, built by `declare(ID)` and the kernel's schemas, equal those of the API
// before (tests/fixtures/api-before.json).
test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(runtimeHalf.version).toBeUndefined();
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});

test("its tokens equal those of the API before declare(ID)", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(
      JSON.parse(JSON.stringify((api as Record<string, unknown>)[name] ?? null)),
      name,
    ).toEqual(value);
});
