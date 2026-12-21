// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and a read; agents and MCP get symbols, diagnostics, quick info and definitions, not
// completions (an editor's). Its index is host-free: Node's library loader is its own entry.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contractProblems } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[]; access?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.typescript, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.typescript");
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id and a read; completions are not an agent's", () => {
  expect(commands().length).toBe(5);
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.access).toBe("read");
  }
  for (const c of [api.Symbols, api.Diagnostics, api.QuickInfoAt, api.DefinitionAt])
    expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  expect(api.Completions.expose ?? []).toEqual([]);
});

test("its client half draws the TypeScript editor and ships in the package", () => {
  expect(fragment.client?.components).toEqual([api.TYPESCRIPT_EDITOR]);
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8"));
  expect(pkg.files).toContain("client");
});

test("the fragment's code is host-free: only ./node reads Node's files", () => {
  const src = join(import.meta.dirname, "..", "src");
  for (const file of [
    "index.ts",
    "api.ts",
    "commands.ts",
    "projects.ts",
    "service.ts",
    "views.ts",
    "libs.ts",
  ])
    expect(readFileSync(join(src, file), "utf8"), file).not.toMatch(/from "node:/);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1010)", () => {
  expect(contractProblems(api)).toEqual([]);
});
