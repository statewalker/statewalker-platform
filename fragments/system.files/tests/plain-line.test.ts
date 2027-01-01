// The words of a line of Markdown, as a list of places shows them.

import { expect, test } from "vitest";
import { plainLine } from "../src/addresses.js";

test.each([
  [
    "- [A diary in Markdown](cabin/diary.md), beside its preview",
    "A diary in Markdown, beside its preview",
  ],
  ["## The *roof* and **its** `beams`", "The roof and its beams"],
  ["1. [ ] Call [[People/Ada|Ada]] about [[roof]]", "1. Call Ada about roof"],
  ["> ![a plan](<my plan.png>) of 2 * 3 * 4 m", "a plan of 2 * 3 * 4 m"],
  ["…see [the offer](documents/off…", "…see the offer"],
  ["snake_case_name and #roof stay, [this] too", "snake_case_name and #roof stay, [this] too"],
])("%s", (line, words) => {
  expect(plainLine(line)).toBe(words);
});
