// @vitest-environment jsdom
// The files in the page's picker (File > Open File…): those last opened first, each saying where
// it is, and Enter opens it.

import { expect, it } from "vitest";
import { fileItems } from "../client/file-picker.js";

const notes = {
  uri: "resource://notes",
  name: "Notes",
  paths: ["b.md", "docs/a.md"],
  truncated: false,
};

it("lists the files last opened first, then by path", () => {
  const items = fileItems([notes], ["resource://gone/x.md", "resource://notes/docs/a.md"]);
  expect(items.map((i) => [i.label, i.detail])).toEqual([
    ["a.md", "docs"],
    ["b.md", ""],
  ]);
  expect(items[0]?.choose).toEqual({
    command: "system.files/open",
    args: { uri: "resource://notes/docs/a.md" },
  });
});

it("says the project when there is more than one", () => {
  const items = fileItems(
    [notes, { uri: "resource://x", name: "X", paths: ["c.md"], truncated: false }],
    [],
  );
  expect(items.map((i) => i.detail)).toEqual(["Notes", "Notes/docs", "X"]);
});

it("keeps a file opened here that its project has no room to list", () => {
  const deep = "resource://notes/a/b/c/deep.md";
  const labels = (truncated: boolean) =>
    fileItems([{ ...notes, truncated }], [deep]).map((i) => i.label);
  expect(labels(true)).toEqual(["deep.md", "b.md", "a.md"]);
  expect(labels(false)).toEqual(["b.md", "a.md"]);
});
