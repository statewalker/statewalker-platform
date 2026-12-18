// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, search and status are agents' and MCP's reads, reindex is not exposed.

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
