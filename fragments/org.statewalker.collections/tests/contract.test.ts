// The fragment's contract as a package: its id is its api's ID, every command is under it, each says
// what an agent needs to know of it, the tokens are plain data; and the masks and names it keeps.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { fileName, parsed, pathOf, written } from "../src/collection.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID; every command is under it, and is whole", () => {
  expect(fragment.id).toBe(api.ID);
  expect(fragment.server).toBeUndefined();
  const commands = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
  ) as { id: string }[];
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
  expect(contractProblems(api)).toEqual([]);
  for (const c of commands) expect(JSON.parse(JSON.stringify(c)), c.id).toEqual(c);
});

test("a path names its project, however it is written", () => {
  for (const [given, kept] of [
    ["notes/a b.md", "notes/a b.md"],
    [" /notes//papers/ ", "notes/papers/"],
    ["! resource://notes/a%20%231.md", "!notes/a #1.md"],
    ["notes/**/*.pdf", "notes/**/*.pdf"],
    ["notes", "notes"],
    ["**/a.md", undefined],
    ["n?tes/a.md", undefined],
    ["", undefined],
    ["notes/../other", undefined],
  ] as const)
    expect(pathOf(given), given).toBe(kept);
});

test("a title makes a file's name, in any script", () => {
  expect(fileName("Cahiers d'été, 2026")).toBe("cahiers-d-été-2026.collection.json");
  expect(fileName("Статьи")).toBe("статьи.collection.json");
  expect(fileName("!?")).toBe("collections.collection.json");
});

test("what is written is read again", () => {
  const held = { title: "x", files: ["notes/a.md", "!notes/b"] };
  expect(parsed(written(held))).toEqual(held);
});
