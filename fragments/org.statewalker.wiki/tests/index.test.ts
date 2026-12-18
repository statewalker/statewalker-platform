// The wiki's citations as pure functions (statewalker/statewalker-platform#313; wiki.core's
// citation form `[[/path#section]]`) and which files are a wiki's documents. Its sections, their
// index and their ranking are the search fragment's (statewalker/statewalker-root#862, its
// tests/blocks.test.ts and tests/search.test.ts).

import { expect, test } from "vitest";
import { citation, indexable, parseCitations } from "../src/index-core.js";

test("indexable: Markdown and text files, not dot paths", () => {
  expect(indexable("a/b.md")).toBe(true);
  expect(indexable("b.MARKDOWN")).toBe(true);
  expect(indexable("c.txt")).toBe(true);
  expect(indexable("d.pdf")).toBe(false);
  expect(indexable(".project/x.md")).toBe(false);
});

test("citations: written as [[/path#section]] and read back", () => {
  expect(citation("guide/setup.md", "install")).toBe("[[/guide/setup.md#install]]");
  expect(citation("faq.txt", "")).toBe("[[/faq.txt]]");
  expect(parseCitations("See [[/guide/setup.md#install]] and [[/faq.txt]], not [[x]].")).toEqual([
    { path: "guide/setup.md", key: "install" },
    { path: "faq.txt", key: "" },
  ]);
});
