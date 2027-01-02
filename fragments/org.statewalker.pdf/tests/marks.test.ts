// Boxes drawn on a page that has a turn of its own, as the page is shown.

import { expect, test } from "vitest";
import { turned, turnedLine } from "../client/marks.js";

test("a box drawn on a page before its turn is where the page shows it", () => {
  // the upper left corner of a page of 200 by 300
  const mark = { page: 1, left: 10, top: 20, width: 30, height: 40 };
  const size = { width: 200, height: 300 };
  const at = (quarters: number) => turned(mark, size, quarters);
  expect(at(0)).toEqual(mark);
  // to the right: that corner is the upper right one
  expect(at(1)).toEqual({ page: 1, left: 240, top: 10, width: 40, height: 30 });
  expect(at(2)).toEqual({ page: 1, left: 160, top: 240, width: 30, height: 40 });
  expect(at(3)).toEqual({ page: 1, left: 20, top: 160, width: 40, height: 30 });
});

test("a line drawn by hand too", () => {
  const line = { page: 1, points: [10, 20, 40, 60] };
  const size = { width: 200, height: 300 };
  expect(turnedLine(line, size, 0)).toEqual(line);
  expect(turnedLine(line, size, 1)).toEqual({ page: 1, points: [280, 10, 240, 40] });
  expect(turnedLine(line, size, 2)).toEqual({ page: 1, points: [190, 280, 160, 240] });
  expect(turnedLine(line, size, 3)).toEqual({ page: 1, points: [20, 190, 60, 160] });
});
