// What a map's layers are drawn with: the colors of a property's values, and which tiles are asked for
// anew after a change.

import { type Ctx, failed } from "@statewalker/core.sdk";
import { LayerChanged } from "@statewalker/fragment.geo-layers/api";
import { expect, test } from "vitest";
import {
  creditsOf,
  legendOf,
  OTHER,
  shapeOf,
  sourceOf,
  withLayers,
  wrongSince,
} from "../client/layers.js";
import { type MapFile, parsed } from "../src/map-file.js";
import { layersNow } from "../src/views.js";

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
  const model = { id: "a", uri: "", problem: "", rev: 5, names: [], reads: [] };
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

test("a layer that is there before the view is opened is not missed", async () => {
  // what is said while a view loads reaches nobody: the view is not in the list yet
  const heard = new Set<(change: string, payload: unknown) => void>();
  const file = "resource://notes/a.csv";
  let asked = 0;
  const open = async () => {
    if (asked++) return { tiles: "tiles/a", deepest: 16, rev: 1, recent: [] };
    setTimeout(() => {
      for (const tell of heard) tell(LayerChanged.id, { file, rev: 0, tiles: [] });
    }, 5);
    return failed("reading", { file: "a.csv", done: 0 });
  };
  // another layer takes longer
  const slow = async () => {
    await new Promise((done) => setTimeout(done, 30));
    return { tiles: "tiles/b", deepest: 16, rev: 1, recent: [] };
  };
  const ctx = {
    workspace: {
      onPublish: (listener: () => void) => {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
    get: () => ({
      question: async () => undefined,
      open: (uri: string) => (uri === file ? open() : slow()),
    }),
    t: async (_: string, text: string) => text,
  } as unknown as Ctx;
  const map = parsed('{"layers":[{"file":"a.csv"},{"file":"b.geojson"}]}') as MapFile;
  const layers = await layersNow(ctx, "resource://notes/trip.map.json", map);
  expect(layers.map(({ problem }) => problem)).toEqual(["", ""]);
  expect(heard.size).toBe(0);
});

test("a file of tiles is drawn as it is: pictures, or each of its layers in a color", () => {
  const base = { version: 8 as const, sources: {}, layers: [] };
  const model = { id: "a", uri: "", problem: "", rev: 1, recent: [], names: [], reads: [] };
  const tiles = { ...model, tiles: "fragment://x/tiles/k", deepest: 9 };
  const layer = { id: "a", file: "a.pmtiles" };
  const drawn = (made: { pictures: boolean; layers: string[] }, color?: string) => {
    const its = { ...layer, ...(color && { color }) };
    const all = [
      {
        layer: its,
        model: { ...tiles, made: { ...made, from: 2, credits: "© A" } },
        values: undefined,
      },
    ];
    expect(creditsOf(all)).toEqual(["© A"]);
    return withLayers(base, [its], all);
  };
  const pictures = drawn({ pictures: true, layers: [] });
  expect(pictures.sources).toMatchObject({
    "layer:a": {
      type: "raster",
      minzoom: 2,
      maxzoom: 9,
      tiles: ["fragment://x/tiles/k/{z}/{x}/{y}"],
    },
  });
  expect(pictures.layers.map(({ type }) => type)).toEqual(["raster"]);
  const vector = drawn({ pictures: false, layers: ["water", "roads"] });
  expect(vector.layers.map(({ type }) => type)).toEqual(
    ["fill", "line", "circle"].flatMap((type) => [type, type]),
  );
  const colors = vector.layers.slice(0, 2).map((l) => (l as { paint: object }).paint);
  expect(colors[0]).not.toEqual(colors[1]);
  // what is pressed on says what its tile says
  const feature = { source: "layer:a", sourceLayer: "water", properties: { name: "Seine" } };
  expect(shapeOf({ ...feature, layer: vector.layers[0] as { id: string } })).toMatchObject({
    layer: "a",
    says: { sourceLayer: "water", properties: { name: "Seine" } },
  });
});
