// What a list shows beside its names, by the place they leave.

import { expect, test } from "vitest";
import { columnsFitting, fitting, givenUp } from "../client/room.js";

const COLUMNS = [80, 150, 130]; // size, modified, type

test("columns appear one after the other as the list gets wider, never at the names' expense", () => {
  const at = (width: number) => columnsFitting(width, [100, 200], COLUMNS);
  expect([250, 280, 429, 430, 559, 560].map(at)).toEqual([0, 1, 1, 2, 2, 3]);
  // not measured yet: all of them
  expect(columnsFitting(undefined, [100], COLUMNS)).toBe(3);
});

test("one very long name takes the columns' place in its own row alone, the nearest first", () => {
  const names = [100, 110, 120, 130, 140, 600];
  expect(columnsFitting(500, names, COLUMNS)).toBe(3);
  // as many names as that are no exception
  expect(columnsFitting(500, [100, 450, 450], COLUMNS)).toBe(0);
  const shown = [80, 150];
  expect(givenUp(800, 100, shown)).toBe(0);
  expect(givenUp(800, 600, shown)).toBe(1);
  expect(givenUp(800, 5000, shown)).toBe(2);
});

test("what fits stops at the first that does not", () => {
  expect(fitting(50, [24, 24, 24])).toBe(2);
  expect(fitting(-5, [24])).toBe(0);
  expect(fitting(undefined, [24, 24])).toBe(2);
});
