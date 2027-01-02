// Light and shadow of the ground, from its heights.

import { expect, test } from "vitest";
import { shadeOf } from "../client/shade.js";

const SIDE = 8;
/** A picture of heights, `at(x, y)` meters high. */
const picture = (at: (x: number, y: number) => number) => {
  const out = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const high = at(x, y) + 32_768;
      out.set([high >> 8, high & 255, (high % 1) * 256, 255], (y * SIDE + x) * 4);
    }
  return out;
};
const TILE = { z: 12, y: 1400 };
/** The color and the strength in the middle. */
const middle = (at: (x: number, y: number) => number, tile = TILE) => {
  const shade = shadeOf(picture(at), SIDE, tile);
  return Array.from(shade.slice((4 * SIDE + 4) * 4).slice(0, 4));
};

test("flat ground has no shadow, however high it is", () => {
  expect(middle(() => 0)[3]).toBe(0);
  expect(middle(() => 4_000.5)[3]).toBe(0);
  expect(middle(() => -400)[3]).toBe(0);
});

test("light comes from the northwest", () => {
  // a slope that rises to the east looks at the west, and one that rises to the south at the north
  for (const lit of [(x: number) => x * 200, (_: number, y: number) => y * 200]) {
    const [white, , , strong = 0] = middle(lit);
    expect(white).toBe(255);
    expect(strong).toBeGreaterThan(10);
    const [black, , , dark = 0] = middle((x, y) => -lit(x, y));
    expect(black).toBe(0);
    expect(dark).toBeGreaterThan(10);
  }
});

test("its edges are shaded as its middle is", () => {
  const shade = shadeOf(
    picture((x) => x * 200),
    SIDE,
    TILE,
  );
  const line = Array.from({ length: SIDE }, (_, x) => shade[(4 * SIDE + x) * 4 + 3]);
  expect(new Set(line).size).toBe(1);
});
