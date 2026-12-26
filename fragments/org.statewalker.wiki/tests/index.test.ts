// The wiki's citations as pure functions (statewalker/statewalker-platform#313; wiki.core's
// citation form `[[/path#section]]`) and which files are a wiki's documents. Its sections, their
// index and their ranking are the search fragment's (statewalker/statewalker-root#862, its
// tests/blocks.test.ts and tests/search.test.ts).

import { expect, test } from "vitest";
import { citation, indexable, parseCitations } from "../src/index-core.js";

test("indexable: documents, not code, data or dot paths", () => {
  expect(indexable("a/b.md")).toBe(true);
  expect(indexable("b.MARKDOWN")).toBe(true);
  expect(indexable("c.txt")).toBe(true);
  for (const name of ["d.pdf", "e.docx", "f.XLSX", "g.pptx", "h.odt", "i.ods", "j.odp"])
    expect(indexable(name)).toBe(true);
  for (const name of ["k.ts", "l.json", "m.csv", "n.png", "docx"])
    expect(indexable(name)).toBe(false);
  expect(indexable(".project/x.md")).toBe(false);
});

test("citations: written as [[/path#section]] and read back", () => {
  expect(citation("guide/setup.md", "install")).toBe("[[/guide/setup.md#install]]");
  expect(citation("faq.txt", "")).toBe("[[/faq.txt]]");
  expect(parseCitations("See [[/guide/setup.md#install]] and [[/faq.txt]], not [[x]].")).toEqual([
    { path: "guide/setup.md", key: "install" },
    { path: "faq.txt", key: "" },
  ]);
  // the marks of a citation in a file's name
  const cite = citation("Budget [v2] 100% #1.xlsx", "costs");
  expect(cite).toBe("[[/Budget %5Bv2%5D 100%25 %231.xlsx#costs]]");
  expect(parseCitations(cite)).toEqual([
    { path: "Budget %5Bv2%5D 100%25 %231.xlsx", key: "costs" },
  ]);
});
