// What a search found, found again in the document it opens (platform#1143): the matches in a text,
// and the one the reader was shown.
import { expect, it } from "vitest";
import { foundIn, foundInParts, nearestFound } from "../src/client-half.js";

const words = (pattern: string) => ({ pattern, flags: "iu" });

it("finds each match, line by line, and nothing for a pattern that is none", () => {
  expect(foundIn("Lamp, lamp\nlamps", words("lamp"))).toEqual([
    { from: 0, to: 4 },
    { from: 6, to: 10 },
    { from: 11, to: 15 },
  ]);
  expect(foundIn("a\nab", { pattern: "^a$" })).toEqual([{ from: 0, to: 1 }]);
  expect(foundIn("a(b", { pattern: "(" })).toEqual([]);
  // one that matches everywhere nothing ends, and marks nothing
  expect(foundIn("abc", { pattern: "x*" })).toEqual([]);
});

it("takes the match among the words that were shown", () => {
  const text = `The lamp is old. ${"Nothing here. ".repeat(20)}A new lamp burns in the harbour.`;
  const matches = foundIn(text, words("lamp"));
  expect(nearestFound(text, matches, "new lamp burns in the harbour")).toBe(1);
  expect(nearestFound(text, matches, "nothing of it")).toBe(0);
  // cut, and with the marks of its source
  expect(nearestFound(text, matches, "… here. A **new lamp** burns in the …")).toBe(1);
  // some of it was written anew since
  expect(nearestFound(text, matches, "a new lamp shone in the harbour")).toBe(1);
  expect(nearestFound(text, matches)).toBe(0);
  expect(nearestFound(text, [], "lamp")).toBe(-1);
});

it("finds in a document's parts, each match in its own", () => {
  const parts = ["", "The lamp", "", "a lamp, a lamp in the harbour"];
  expect(foundInParts(parts, { ...words("lamp"), near: "lamp in the harbour" })).toEqual({
    matches: [
      { part: 1, from: 4, to: 8 },
      { part: 3, from: 2, to: 6 },
      { part: 3, from: 10, to: 14 },
    ],
    nearest: 2,
  });
  expect(foundInParts(["ab", "cd"], { pattern: "b\\nc" }).matches).toEqual([
    { part: 0, from: 1, to: 2 },
  ]);
  expect(foundInParts([], words("lamp"))).toEqual({ matches: [], nearest: -1 });
});
