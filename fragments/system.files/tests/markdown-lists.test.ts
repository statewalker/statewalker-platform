import { expect, test } from "vitest";
import { markdownDocument } from "../src/content/index.js";

const read = (text: string) =>
  markdownDocument("a.md", text)
    .blocks()
    .map(({ children, start }) => [
      (children as { text: string }[] | undefined)?.map((c) => c.text).join(""),
      start,
    ]);

test("the paragraphs of a list's item have a line end between them", () => {
  expect(read("# T\n\n- one\n\n  two\n\n\n  three\n- four\n\ntext\n\nmore")).toEqual([
    ["T", undefined],
    ["one\ntwo\nthree", undefined],
    ["four", undefined],
    ["text", undefined],
    ["more", undefined],
  ]);
});

test("an item after a paragraph has its number, where it is not the first", () => {
  expect(read("1. a\n2. b\n\ntext\n\n3. c\n4. d\n\n- e")).toEqual([
    ["a", undefined],
    ["b", undefined],
    ["text", undefined],
    ["c", 3],
    ["d", undefined],
    ["e", undefined],
  ]);
});
