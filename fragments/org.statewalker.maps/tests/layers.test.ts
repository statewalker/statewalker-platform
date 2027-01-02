// What a map's layers are drawn with: the colors of a property's values, and which tiles are asked for
// anew after a change.

import { expect, test } from "vitest";
import { legendOf, OTHER, shapeOf, sourceOf, wrongSince } from "../client/layers.js";

const values = { property: "use", different: 0, most: [], steps: [] };

test("kinds have a color each, the rarer ones one, and measures go from light to dark", () => {
  const most = Array.from({ length: 12 }, (_, i) => ({ value: `k${i}`, count: 20 - i }));
  const kinds = legendOf({ ...values, different: 30, most });
  expect(kinds.numbers).toBe(false);
  expect(kinds.rows).toHaveLength(9);
  expect(new Set(kinds.rows.map(({ color }) => color)).size).toBe(9);
  expect(kinds.rows[8]).toEqual({ color: OTHER });
  const floors = [1, 2, 3].map((value) => ({ value, count: 1 }));
  const few = legendOf({ ...values, different: 3, most: floors, steps: [1, 2, 3] });
  expect(few).toMatchObject({ numbers: false, rows: [{ value: 1 }, { value: 2 }, { value: 3 }] });
  const many = legendOf({ ...values, different: 500, most: floors, steps: [0, 10, 50] });
  expect(many).toMatchObject({ numbers: true, rows: [{ from: 0 }, { from: 10 }, { from: 50 }] });
});

test("only the tiles that changes made wrong are asked for anew, when all changes are known", () => {
  const model = { id: "a", uri: "", problem: "", rev: 5 };
  const recent = [
    { rev: 4, tiles: ["1/0/0", "2/1/1"] },
    { rev: 5, tiles: ["2/1/1"] },
  ];
  expect(wrongSince(5, { ...model, recent })).toEqual([]);
  expect(wrongSince(4, { ...model, recent })).toEqual(["2/1/1"]);
  expect(wrongSince(3, { ...model, recent })).toEqual(["1/0/0", "2/1/1"]);
  expect(wrongSince(2, { ...model, recent })).toBe("all");
  expect(wrongSince(4, { ...model, recent: [] })).toBe("all");
});

test("a feature of the map is a shape of its layer, and one of the base map is none", () => {
  const properties = { id: "7" };
  expect(shapeOf({ source: sourceOf("a:b"), properties })).toEqual({ layer: "a:b", id: "7" });
  expect(shapeOf({ source: "base", properties })).toBeUndefined();
});

test("a kind keeps its color when another one becomes the most frequent", () => {
  const colors = (most: { value: string; count: number }[]) =>
    new Map(legendOf({ ...values, different: 2, most }).rows.map((r) => [r.value, r.color]));
  const house = { value: "house", count: 2 };
  expect(colors([{ value: "shop", count: 3 }, house])).toEqual(
    colors([house, { value: "shop", count: 1 }]),
  );
});
