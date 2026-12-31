// The fragment's contract as a package: its id is its api's ID, every command and adapter it names
// is under that id, and it ships a format for .docx and .odt.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.doc-versions, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.doc-versions");
  expect(fragment.id).toBe(api.ID);
});

test("every command and adapter the api names is under the fragment's id", () => {
  const tokens = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && (v?.kind === "command" || v?.kind === "adapter"));
  expect(tokens.length).toBeGreaterThan(5);
  for (const t of tokens) expect(String(t.id).startsWith(`${api.ID}/`), String(t.id)).toBe(true);
});

test("it provides a document format for OOXML and ODF documents", () => {
  const formats = (declaredContributions(fragment) ?? []).filter(
    (c) => c.kind === "adapter" && c.id === api.DocumentFormat.id,
  ) as { extensions?: string[] }[];
  const extensions = formats.flatMap((f) => f.extensions ?? []);
  expect(extensions).toEqual(expect.arrayContaining([".docx", ".xlsx", ".pptx", ".odt", ".ods"]));
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1009)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("no menu lists Versions… for every file: it is offered on documents (file-info.ts)", () => {
  const show = (declaredContributions(fragment) ?? []).find(
    (c) => c.kind === "command" && c.id === api.ShowVersions.id,
  );
  expect(show).toMatchObject({
    title: "Versions…",
  });
  expect((show as { menus?: unknown[] }).menus ?? []).toEqual([]);
  expect((declaredContributions(fragment) ?? []).some((c) => c.kind === "menu")).toBe(false);
});

// statewalker/statewalker-root#1020: the tokens built by `declare(ID)` from core.sdk's schemas
// equal those of the API before it (`commandToken(\`${ID}/…\`, { input: json(v.strictObject(…)) })`),
// kept in tests/fixtures/api-before.json.
test("its tokens are those of the API before declare(ID) and core.sdk's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  expect(Object.keys(before).length).toBe(9);
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify((api as Record<string, unknown>)[name])), name).toEqual(value);
});

// statewalker/statewalker-root#1020: the runtime half stands alone (no server part, no version, its
// contributions data); the package's entries pair it with its server part and its version.
test("the runtime half stands alone; the package pairs it with its server part and version", async () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(5);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(paired.version).toBe(pkg.version);
  expect(Object.keys(paired.server ?? {})).toEqual([
    "has",
    "versions",
    "parts",
    "read",
    "write",
    "save",
    "name",
    "move",
    "diff",
  ]);
});
