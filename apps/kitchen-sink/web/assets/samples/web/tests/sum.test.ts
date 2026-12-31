import { expect, test } from "vitest";
import { sum } from "../src/sum.ts";

test.each([
  [1, 2, 3],
  [2, 2, 4],
])("%i + %i = %i", (a, b, c) => expect(sum(a, b)).toBe(c));
