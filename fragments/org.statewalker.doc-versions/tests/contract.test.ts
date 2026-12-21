// The fragment's contract as a package: its id is its api's ID, every command and adapter it names
// is under that id, and it ships a format for .docx and .odt.

import { contractProblems } from "@statewalker/core.kernel";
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
  const formats = (fragment.contributes?.({} as never) ?? []).filter(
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

test("its menu item is the Show command's own: Versions… in the explorer's context menu", () => {
  const show = (fragment.contributes?.({} as never) ?? []).find(
    (c) => c.kind === "command" && c.id === api.ShowVersions.id,
  );
  expect(show).toMatchObject({
    title: "Versions…",
    menus: [{ menu: "system.explorer/context", group: "5", when: ["file"], title: "Versions…" }],
  });
  expect((fragment.contributes?.({} as never) ?? []).some((c) => c.kind === "menu")).toBe(false);
});
