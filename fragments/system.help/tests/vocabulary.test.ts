// Which terms a query names, in any language.

import { expect, test } from "vitest";
import { plain, summary } from "../src/gather.js";
import { termsIn, wordsOf } from "../src/vocabulary.js";

const term = (name: string, ...synonyms: string[]) => ({
  id: name,
  term: name,
  definition: "",
  synonyms,
});
const terms = [
  term("Storage", "mount", "hard drive"),
  term("Représentation", "vue"),
  term("Версия"),
];
const named = (query: string) => termsIn(query, terms).map((o) => o.term);

test("a term is named by itself or a synonym, in another form, or while it is typed", () => {
  expect(named("add a mount")).toEqual(["Storage"]);
  expect(named("Mounts")).toEqual(["Storage"]);
  expect(named("stor")).toEqual(["Storage"]);
  expect(named("representation")).toEqual(["Représentation"]);
  expect(named("версии файла")).toEqual(["Версия"]);
  // every word of a synonym
  expect(named("hard")).toEqual(["Storage"]);
  expect(named("a hard question")).toEqual([]);
  expect(named("")).toEqual([]);
});

test("words, plain text and its first sentence", () => {
  expect(wordsOf("L’été, à 3 h.")).toEqual(["l", "ete", "a", "3", "h"]);
  expect(plain("# Title\n\n- **Bold** and `code`, [a page](help:x/y).")).toBe(
    "Title Bold and code, a page.",
  );
  expect(summary("## Title\n\nFirst one. Second one.")).toBe("First one.");
});
