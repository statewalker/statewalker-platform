// @vitest-environment jsdom
// A map without WebGL: the same colors, the same shapes under the hand, the same places.

import Point from "@mapbox/point-geometry";
import { GeomType, TileCache, View } from "protomaps-leaflet";
import { expect, test, vi } from "vitest";
import { boardIn } from "../client/boards.js";
import { colorsOf, MARK, OTHER, STEPS, type ToDraw } from "../client/layers.js";
import { drawingWith, Sources, shapeAt } from "../client/simple-layers.js";
import type { MapContent } from "../src/api.js";

// jsdom draws nothing, and Leaflet takes it for a browser that has no levels between two
vi.hoisted(() =>
  Object.assign(window, {
    WebKitCSSMatrix: class {
      m11 = 1;
    },
  }),
);

const layer = (id: string, more = {}) => ({ id, file: `${id}.geojson`, ...more });
const model = (id: string, more = {}) => ({
  ...{ id, uri: id, problem: "", names: [], reads: [], deepest: 16 },
  ...{ tiles: `fragment://org.statewalker.geo-layers/tiles/${id}`, rev: 1, recent: [], ...more },
});
const draws = (id: string, more = {}, its = {}): ToDraw => ({
  ...{ layer: layer(id, more), model: model(id, its), values: undefined },
});
const values = { property: "use", different: 2, steps: [] };
const nothing = { background: "#fff", sources: new Map(), paint: [], labels: [] };
/** Answers every tile with nothing in it. */
const page = () => {
  const asked: string[] = [];
  const request = async (_: string, path: string) => {
    asked.push(path);
    return new Response(null, { status: 204 });
  };
  return { asked, request };
};

test("a shape has the color that MapLibre gives it", () => {
  vi.stubGlobal("CSS", { supports: (_: string, color: string) => /^(#|red)/.test(color) });
  const own = colorsOf({ layer: layer("a"), values: undefined }, "#111111");
  expect([own({}), own({ c: "red" }), own({ c: "red" }), own({ c: "no color" })]).toEqual([
    ...["#111111", "red", "red", "#111111"],
  ]);
  const most = [true, false].map((value) => ({ value, count: 1 }));
  const kinds = colorsOf({ layer: layer("a", { by: "use" }), values: { ...values, most } }, "");
  // a tile says yes and no as 1 and 0
  expect(new Set([kinds({ v: 1 }), kinds({ v: 0 }), kinds({ v: 2 }), kinds({})]).size).toBe(3);
  expect([kinds({ v: 2 }), kinds({})]).toEqual([OTHER, OTHER]);
  const many = { ...values, most: [], different: 500, steps: [0, 10, 50] };
  const numbers = colorsOf({ layer: layer("a", { by: "use" }), values: many }, "");
  expect([-5, 9, 10, 70].map((v) => numbers({ v }))).toEqual([
    ...[STEPS[0], STEPS[0], STEPS[2], STEPS[4]],
  ]);
  expect(numbers({ v: "ten" })).toBe(OTHER);
});

test("layers lie in their order, the chosen shape is marked, and a hidden layer is not asked for", () => {
  const sources = new Sources(page());
  const all = [draws("a"), draws("b", { hidden: true }), draws("c")];
  const layers = all.map((its) => its.layer);
  const seen = sources.of(all);
  expect(seen.map(({ its }) => its.layer.id)).toEqual(["a", "c"]);
  const rules = (chosen?: { layer: string; id: string }) =>
    drawingWith(nothing, layers, seen, chosen).paint.map((r) => `${r.dataSource}/${r.dataLayer}`);
  const plain = [0, 1].flatMap((i) => ["f0", "l0", "g0"].map((part) => `layer${i}/${part}`));
  expect(rules()).toEqual(plain);
  expect(rules({ layer: "c", id: "7" })).toEqual([...plain, "layer1/l0", "layer1/g0"]);
  const marked = drawingWith(nothing, layers, seen, { layer: "c", id: "7" }).paint.at(-2);
  expect(marked?.filter?.(3, { props: { id: 7 } } as never)).toBe(true);
  expect(marked?.symbolizer).toMatchObject({ color: { str: MARK } });
});

test("after a change only its tiles are asked for again, and others when nobody knows which", async () => {
  const { asked, request } = page();
  const sources = new Sources({ request } as never);
  const load = async (its: object) => {
    const [seen] = sources.of([draws("a", { by: "use" }, its)]);
    for (const x of [0, 1]) await seen?.view.tileCache.get({ z: 1, x, y: 0 });
    return asked.splice(0).map((path) => path.split("/").slice(2).join("/"));
  };
  expect(await load({})).toEqual(["1/0/0/use", "1/1/0/use"]);
  expect(await load({})).toEqual([]);
  expect(await load({ rev: 2, recent: [{ rev: 2, tiles: ["1/1/0"] }] })).toEqual(["1/1/0/use"]);
  expect(await load({ rev: 9, recent: [] })).toHaveLength(2);
});

test("of the shapes under the hand the highest is taken: a point before an area", () => {
  // the tile of the whole world as it is kept, 512 pixels wide
  const near = (...found: [GeomType, string, object][]) => {
    const box = [
      new Point(200, 200),
      new Point(300, 200),
      new Point(300, 300),
      new Point(200, 300),
    ];
    const data = new Map<string, object[]>();
    for (const [geomType, layerName, props] of found) {
      const geom = [geomType === GeomType.Point ? [new Point(256, 256)] : box];
      data.set(layerName, [...(data.get(layerName) ?? []), { geomType, props, geom }]);
    }
    const cache = new TileCache({ get: async () => new Map() }, 512);
    cache.cache.set("0:0:0", { used: 0, data: data as never });
    return new View(cache, 0, 1);
  };
  const a = { its: draws("a"), view: near([1, "g0", { id: 1 }]) };
  const b = { its: draws("b"), view: near([3, "f0", { id: 3 }], [1, "g0", { id: 2 }]) };
  const names = { its: draws("b"), view: near([1, "t0", { id: 4 }]) };
  expect(shapeAt([a, b], [0, 0], 3)).toEqual({ layer: "b", id: "2" });
  expect(shapeAt([a, names], [0, 0], 3)).toEqual({ layer: "a", id: "1" });
  // beside the point, and inside the area; then outside of both
  expect(shapeAt([a, b], [20, 0], 3)).toEqual({ layer: "b", id: "3" });
  expect(shapeAt([a, b], [90, 0], 3)).toBeUndefined();
  const made = { pictures: false, layers: ["roads"], from: 0, credits: "" };
  const tiles = { its: draws("c", {}, { made }), view: near([3, "roads", { name: "N1" }]) };
  expect(shapeAt([a, tiles], [0, 0], 3)).toMatchObject({
    ...{ layer: "c", says: { sourceLayer: "roads", properties: { name: "N1" } } },
  });
  const pictures = { ...tiles, its: draws("c", {}, { made: { ...made, pictures: true } }) };
  expect(shapeAt([a, pictures], [0, 0], 3)).toEqual({ layer: "a", id: "1" });
});

test("the board: its camera is the file's, and its places are buttons", async () => {
  // no WebGL, and a canvas that takes all
  const ctx = new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((type: string) =>
    type === "2d" ? ctx : null) as never);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  CSSStyleSheet.prototype.replaceSync ??= () => {};
  document.adoptedStyleSheets ??= [];
  for (const [side, size] of Object.entries({ clientWidth: 800, clientHeight: 600 }))
    vi.spyOn(HTMLElement.prototype, side as "clientWidth", "get").mockReturnValue(size);
  const container = document.createElement("div");
  document.body.append(container);
  const places = [{ id: "tower", at: [2.2945, 48.8584] as [number, number], name: "Tower" }];
  const map: MapContent = {
    center: [2.34, 48.86],
    zoom: 12.4,
    look: "light",
    relief: "off",
    places,
    layers: [],
  };
  const [select, pressed] = [vi.fn(), vi.fn()];
  const drawn = { rev: "a", deepest: 0, credits: "", regions: 0 } as never;
  const options = { container, drawn, map, layers: [], unnamed: "Place", select, pressed };
  const board = await boardIn({ context: page(), ...options });
  expect(board.camera).toEqual({ center: [2.34, 48.86], zoom: 12.4 });
  board.name("Map trip");
  expect(container.querySelector("[role=region]")?.getAttribute("aria-label")).toBe("Map trip");
  const tower = () => container.querySelector<HTMLElement>("[data-map-place=tower]");
  expect(tower()?.getAttribute("aria-label")).toBe("Tower");
  tower()?.click();
  expect(select).toHaveBeenCalledWith("tower");
  expect(pressed).not.toHaveBeenCalled();
  board.look({ center: [10, 50], zoom: 5.25 });
  expect(board.camera).toEqual({ center: [10, 50], zoom: 5.25 });
  expect(board.at([10, 50])).toEqual({ x: 400, y: 300 });
  // a step goes to a whole level, where letters are sharp
  board.zoom(1);
  expect(board.camera.zoom).toBe(6);
  board.show({ ...map, places: [] }, drawn, [], true);
  expect(tower()).toBeNull();
  board.dispose();
  expect(container.childElementCount).toBe(0);
});
