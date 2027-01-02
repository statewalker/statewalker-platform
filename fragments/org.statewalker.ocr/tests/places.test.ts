// Where the lines of recognized text stand: in a picture, askew or turned, and on the page it fills.

import { expect, test } from "vitest";
import { turned } from "../src/pixels.js";
import { lineOf, type Matrix, placed, turnedBack } from "../src/places.js";

const at = (m: Matrix, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const word = (text: string, left: number, top: number, right: number, bottom: number) => ({
  text,
  left,
  top,
  right,
  bottom,
});
const close = (its: number[], to: number[]) =>
  its.forEach((n, i) => {
    expect(n).toBeCloseTo(to[i] as number, 3);
  });

test("a line goes from its first word to its last, each word at its own place", () => {
  const line = lineOf([word("one", 100, 40, 200, 60), word("two", 250, 40, 300, 60)], 1000, 200);
  close(at(line.at, 0, 0), [0.1, 0.7]);
  close(at(line.at, 1, 1), [0.3, 0.8]);
  expect(line.words).toEqual([
    ["one", 0, 0.5],
    ["two", 0.75, 1],
  ]);
  // on a page that the picture fills
  const [page] = placed([line], [500, 0, 0, 100, 10, 20]);
  close(at(page?.at as Matrix, 0, 0), [60, 90]);
});

test("a line of a scan that lies askew leans as its words do", () => {
  const words = [0, 1, 2, 3, 4].map((i) =>
    word(`w${i}`, i * 200, 100 + i * 10, i * 200 + 150, 120 + i * 10),
  );
  const { at: m } = lineOf(words, 1000, 1000);
  const [, low = 0] = at(m, 1, 0);
  const [, high = 0] = at(m, 0, 0);
  expect(high - low).toBeCloseTo((950 * 10) / 200 / 1000, 3);
});

test("the lines of a picture that was turned to be read stand where they are in it", () => {
  const [width, height] = [40, 20];
  for (const degrees of [90, 180, 270]) {
    const data = new Uint8Array(width * height).fill(255);
    // a dot, at 30 from the left and 4 from the top
    data[4 * width + 30] = 0;
    const its = turned({ width, height, data }, degrees);
    const p = its.data.indexOf(0);
    const [x, y] = [p % its.width, Math.floor(p / its.width)];
    const [line] = turnedBack(
      [lineOf([word("dot", x, y, x + 1, y + 1)], its.width, its.height)],
      degrees,
    );
    close(at(line?.at as Matrix, 0.5, 0.5), [30.5 / width, 1 - 4.5 / height]);
  }
});
