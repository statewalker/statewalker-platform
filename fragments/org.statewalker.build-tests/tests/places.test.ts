// Where a failure is in the project's sources: its stack's places in the bundle, by the source map.

import { expect, test } from "vitest";
import { framesOf, placesOf } from "../src/places.js";

test("a place of the bundle is the last mapping before it, in a source of the project only", () => {
  // line 1: a.ts 1:1 from column 1, a.ts 2:3 from column 11; line 2: a package's file
  const place = placesOf({ sources: ["a.ts", undefined], mappings: "AAAA,UACE;ACAA" });
  expect(place(1, 5)).toEqual({ path: "a.ts", line: 1, column: 1 });
  expect(place(1, 14)).toEqual({ path: "a.ts", line: 2, column: 3 });
  expect(place(2, 1)).toBeUndefined();
  expect(place(9, 1)).toBeUndefined();
});

test("the lines a host puts before the bundle are taken off, by the stack of its first line", () => {
  const stack = "Error: no\n    at add (blob:x/test.js:12:7)\n    at other.js:1:1";
  expect(framesOf(stack)).toEqual([{ line: 12, column: 7 }]);
  expect(framesOf(stack, "Error\n    at test.js:2:40")).toEqual([{ line: 11, column: 7 }]);
});
