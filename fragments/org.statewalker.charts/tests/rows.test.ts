// The rows of a file: a table by its first line, a list of objects.

import { expect, test } from "vitest";
import { MAX_COLUMNS, MAX_ROWS } from "../src/api.js";
import { rowsOf, tooLarge } from "../src/rows.js";

const read = (name: string, text: string) => rowsOf(name, new TextEncoder().encode(text));

test("a table's lines by the names of its first one; empty lines are none", () => {
  expect(read("a.csv", 'room;cost\n"Bath; small";"1,5"\n\n')).toEqual([
    { room: "Bath; small", cost: "1,5" },
  ]);
  expect(read("a.csv", "2,\n1,5\n")).toEqual([{ "2": "1", "2'": "5" }]);
  expect(read("a.tsv", "Room, floor, side\tCost\nKitchen, 1, N\t40\n")).toEqual([
    { "Room, floor, side": "Kitchen, 1, N", Cost: "40" },
  ]);
  expect(read("A.TSV", "a\tb\n1\t2\n")).toEqual([{ a: "1", b: "2" }]);
  // a column with no name, a name that comes twice, a line that is short
  expect(read("a.csv", "a,,a\n1,2,3\n4\n")).toEqual([
    { a: "1", "2": "2", "3": "3" },
    { a: "4", "2": "", "3": "" },
  ]);
  expect(read("a.csv", "")).toBeUndefined();
});

test("a list of objects, and nothing else, of a JSON file", () => {
  expect(read("a.json", '[{ "a": 1 }]')).toEqual([{ a: 1 }]);
  for (const text of ['{ "a": 1 }', "[1]", "[", '"a"'])
    expect(read("a.json", text)).toBeUndefined();
  expect(read("a.xlsx", "a,b\n1,2")).toBeUndefined();
});

test("a table too large for a chart is refused before its rows are made", () => {
  const wide = (n: number) => `${",".repeat(n - 1)}\n1\n`;
  expect(read("a.csv", wide(MAX_COLUMNS))).toHaveLength(1);
  expect(read("a.csv", wide(2_000_000))).toBe("too-large");
  expect(read("a.csv", `a\n${"1\n\n".repeat(MAX_ROWS)}`)).toHaveLength(MAX_ROWS);
  // 900,000 rows of 3,000 columns ran out of memory
  const names = Array.from({ length: MAX_COLUMNS }, (_, i) => `c${i}`).join(",");
  expect(read("a.csv", `${names}\n${"1\n".repeat(900_000)}`)).toBe("too-large");
  // as many columns as rows
  const own = Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => ({ [`c${i}`]: 1 }));
  expect(tooLarge(own)).toBe(true);
  expect(tooLarge(own.slice(1))).toBe(false);
}, 10_000);
