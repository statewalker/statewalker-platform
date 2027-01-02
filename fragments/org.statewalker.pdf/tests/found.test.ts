// The boxes over the words found on a page, from those of its letters.

import type { PdfPageGeometry } from "@embedpdf/models";
import { expect, test } from "vitest";
import { boxesOf, lettersOf } from "../client/found.js";

/** A run of letters of 10 by 12, the first one the page's letter `charStart`. */
const run = (charStart: number, count: number, x: number, y: number) => ({
  charStart,
  rect: { x, y, width: count * 10, height: 12 },
  glyphs: Array.from({ length: count }, (_, i) => ({
    x: x + i * 10,
    y,
    width: 10,
    height: 12,
    flags: 0,
  })),
});

test("a match has one box on each line it is on, whatever its runs", () => {
  // "the lamp" in two runs, a line's end the engine made up, then the next line
  const end = { ...run(8, 1, 0, 0), glyphs: [{ x: 0, y: 0, width: 0, height: 0, flags: 2 }] };
  const page: PdfPageGeometry = {
    runs: [run(0, 6, 100, 50), run(6, 2, 160, 51), end, run(9, 5, 100, 70)],
  };
  expect(boxesOf(page, { from: 4, to: 8 })).toEqual([{ x: 140, y: 50, width: 40, height: 13 }]);
  expect(boxesOf(page, { from: 7, to: 11 })).toEqual([
    { x: 170, y: 51, width: 10, height: 12 },
    { x: 100, y: 70, width: 20, height: 12 },
  ]);
  expect(boxesOf(page, { from: 20, to: 22 })).toEqual([]);
});

test("letters the engine leaves out of the text do not move what is marked", () => {
  // "docu-ments" cut at the line's end by a mark that is a letter of the page, and not of its text
  const { text, among } = lettersOf([..."docu", "", ..."ments: lamp"]);
  expect(text).toBe("documents: lamp");
  const from = text.indexOf("lamp");
  expect(among({ from, to: from + 4 })).toEqual({ from: from + 1, to: from + 5 });
  expect(among({ from: 0, to: 9 })).toEqual({ from: 0, to: 10 });
});
