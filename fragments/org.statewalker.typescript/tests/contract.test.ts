// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and a read; agents and MCP get symbols, diagnostics, quick info and definitions, not
// completions (an editor's). Its index is host-free: Node's library loader is its own entry.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = runtimeHalf;

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[]; access?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.typescript, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.typescript");
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id and reads, but a rename; completions are not an agent's", () => {
  expect(commands().length).toBe(9);
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.access).toBe(c.id === api.RenameSymbol.id ? "write" : "read");
  }
  for (const c of [
    api.Symbols,
    api.Diagnostics,
    api.QuickInfoAt,
    api.DefinitionAt,
    api.ReferencesAt,
    api.RenameSymbol,
  ])
    expect(c.expose, c.id).toEqual(["agent", "mcp"]);
  for (const c of [api.Completions, api.FormatText, api.LanguageServerRequest])
    expect(c.expose ?? [], c.id).toEqual([]);
});

test("the Problems view asks it about the files open in editors (code.problems)", () => {
  expect(api.Diagnostics.tags).toEqual(["code.read", "code.problems"]);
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
    "halves.ts",
    "lsp.ts",
    "programs.ts",
    "projects.ts",
    "server.ts",
    "service.ts",
    "views.ts",
    "libs.ts",
    "packages.ts",
    "specifiers.ts",
  ])
    expect(readFileSync(join(src, file), "utf8"), file).not.toMatch(/from "node:/);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1010)", () => {
  expect(contractProblems(api)).toEqual([]);
});

// The amended declaration API (statewalker/statewalker-root#1021): the runtime half carries no
// version (its package's, paired by the host) and no server part, and declares its contributions
// as data; its tokens, built by `declare(ID)` and core.sdk's schemas, equal those of the API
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

test("the runtime half does not import TypeScript: the server part does", async () => {
  const importsOf = async (entry: string) => {
    const bundle = await rolldown({
      input: join(import.meta.dirname, "..", "src", entry),
      external: /^[^./]/,
    });
    const { output } = await bundle.generate({ format: "esm" });
    await bundle.close();
    return output.flatMap((o) => (o.type === "chunk" ? o.imports : []));
  };
  expect(await importsOf("index.ts")).not.toContain("typescript-js");
  expect(await importsOf("server.ts")).toContain("typescript-js");
});
