// How words are found in the text of a page.

import { expect, test } from "vitest";
import { Words } from "../src/found.js";

const found = (words: string[], text: string, whole = false) => {
  const letters = [...text];
  return new Words(words, whole)
    .in(letters)
    .map(({ from, to, word }) => [letters.slice(from, to).join(""), word]);
};

test("words are found in any case, over lines, cut by a hyphen, and with letters printed as one", () => {
  expect(found(["john smith"], "Dear John\r\nSmith, JOHN  SMITH")).toEqual([
    ["John\r\nSmith", 0],
    ["JOHN  SMITH", 0],
  ]);
  expect(found(["Kunde"], "der Kun-\r\nde und der Kun\u0002de, der Kun\u00adde")).toHaveLength(3);
  expect(found(["Jean-Pierre"], "Jean-Pierre, Jean-\r\nPierre")).toHaveLength(2);
  expect(found(["office"], "The o\ufb03ce")).toEqual([["o\ufb03ce", 0]]);
  expect(found(["John Smith"], "JohnSmith")).toHaveLength(1);
  expect(found(["Иванов", "a.b"], "ИВАНОВ a.b axb")).toEqual([
    ["ИВАНОВ", 0],
    ["a.b", 1],
  ]);
  expect(found(["", "  ", "-"], "a - b")).toEqual([]);
});

test("signs are the same as a keyboard and a printed text have them", () => {
  expect(found(["O'Brien"], "Mr O\u2019Brien, O'Brien, O\u00b4Brien")).toHaveLength(3);
  expect(found(["O\u2019Brien"], "Mr O'Brien")).toHaveLength(1);
  expect(found(['"Nord"'], "the \u201eNord\u201c and \u201cNord\u201d")).toHaveLength(2);
  expect(found(["2024-25"], "in 2024\u201325")).toHaveLength(1);
});

test("an accent may be a letter of its own, in the word or in the text", () => {
  const [one, two] = ["Ren\u00e9", "Rene\u0301"];
  for (const word of [one, two])
    expect(found([word], `a ${one}, ${two}.`)).toEqual([
      [one, 0],
      [two, 0],
    ]);
  expect(found(["Rene"], two)).toEqual([]);
});

test("letters that stand apart, one to a box", () => {
  expect(found(["123456789"], "SSN 1 2 3  4 5 6 7 8 9 one")).toEqual([["1 2 3  4 5 6 7 8 9", 0]]);
  expect(found(["secret"], "S E C R E T")).toHaveLength(1);
  // and by themselves, as before
  expect(found(["3", "4 5"], "1 2 3 4 5", true)).toEqual([
    ["3", 0],
    ["4 5", 1],
  ]);
  expect(found(["23"], "1 2\r\n3 4")).toEqual([]);
  expect(found(["sart"], "is this art")).toEqual([]);
});

test("words in an address", () => {
  const words = new Words(["John Smith", "Jos\u00e9"]);
  for (const text of [
    "a?q=John%20Smith",
    "a/john+smith",
    "a/John_Smith",
    "a/Jos%C3%A9",
    "a/Jos%E9",
  ]) {
    expect(words.has(text)).toBe(false);
    expect(words.hasAny(text)).toBe(true);
  }
  expect(words.hasAny("a/100%/%zz/%ff")).toBe(false);
});

test("whole words only, when that is asked", () => {
  expect(found(["Ann"], "Ann plans, planning with Ann's", false)).toHaveLength(3);
  expect(found(["Ann"], "Ann, planning with Ann's annex", true)).toHaveLength(2);
  expect(found(["Müller"], "Müllers Müller", true)).toHaveLength(1);
});

test("a title without them", () => {
  const words = new Words(["John Smith"]);
  expect(words.without("Letter of John Smith, to john smith", "…")).toBe("Letter of …, to …");
  expect(words.has("JOHN SMITH")).toBe(true);
  expect(words.without("nobody", "…")).toBe("nobody");
});
