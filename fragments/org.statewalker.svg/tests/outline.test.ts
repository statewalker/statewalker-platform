// The `d` of a path as points with handles, and back.

import { expect, test } from "vitest";
import { cornersIn, pathOf, piecesOf } from "../src/outline.js";

test("lines, one after another and from where they are", () => {
  expect(piecesOf("M10 10h20v5l-5,5H10z m40-.5.5.5 1 1")).toEqual([
    {
      closed: true,
      points: [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
        { x: 30, y: 15 },
        { x: 25, y: 20 },
        { x: 10, y: 20 },
      ],
    },
    {
      points: [
        { x: 50, y: 9.5 },
        { x: 50.5, y: 10 },
        { x: 51.5, y: 11 },
      ],
    },
  ]);
});

test("curves, smooth ones and arcs", () => {
  const [one] = piecesOf("M0 0C0 10 10 20 20 20S40 30 40 40");
  expect(one?.points[1]).toEqual({ x: 20, y: 20, in: [-10, 0], out: [10, 0] });
  expect(pathOf(piecesOf("M0 0Q15 0 15 15T30 30"))).toBe("M0 0C10 0 15 5 15 15C15 25 20 30 30 30");
  // half a circle, its flags written together
  const [half] = piecesOf("M0 0a10 10 0 0120 0");
  expect(half?.points.map(({ x, y }) => [x, y])).toEqual([
    [0, 0],
    [10, -10],
    [20, 0],
  ]);
});

test("a curve that closes on its first point has no point twice, and what can't be read ends it", () => {
  const d = "M10 0C15 0 20 5 20 10C20 20 0 20 0 10C0 5 5 0 10 0Z";
  const [ring] = piecesOf(d);
  expect(ring?.points).toHaveLength(3);
  expect(pathOf([ring as never])).toBe(d);
  expect(piecesOf("M0 0L10 10 L5 oops")[0]?.points).toHaveLength(2);
  expect(piecesOf("L5 5")).toEqual([]);
  expect(cornersIn("0,0 10,0 10", true)[0]?.points).toHaveLength(2);
});
