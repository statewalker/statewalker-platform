// The parts of it that need no database: places on the square, packed shapes, the cells they stand
// in, files read piece by piece, and tiles.

import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { expect, test } from "vitest";
import { Cutter } from "../src/cut.js";
import { Features, featureOf } from "../src/geojson.js";
import {
  back,
  boxOfTile,
  DEEPEST,
  isTile,
  Turns,
  there,
  tilesOver,
  Unread,
  WORLD,
} from "../src/index.js";
import { Cells, edgesOf, pack, type Shape, unpack, WIDE } from "../src/rings.js";

const feature = (type: string, coordinates: unknown, properties: object = {}) =>
  JSON.stringify({ type: "Feature", properties, geometry: { type, coordinates } });
const shaped = (type: string, coordinates: unknown) =>
  featureOf(feature(type, coordinates), WORLD).shape as Shape;

test("a place of the world is where the maps of the web have it, and comes back", () => {
  // the tile 12/2074/1409 holds the Louvre
  const [x, y] = there(WORLD, [2.3376, 48.8606]);
  const side = WIDE / 2 ** 12;
  expect([Math.floor(x / side), Math.floor(y / side)]).toEqual([2074, 1409]);
  const [lon, lat] = back(WORLD, x, y);
  expect(lon).toBeCloseTo(2.3376, 5);
  expect(lat).toBeCloseTo(48.8606, 5);
  // the poles and the date line lie on the edge, and numbers that are no degrees are said
  expect(there(WORLD, [180, -90])).toEqual([WIDE - 1, WIDE - 1]);
  expect(() => there(WORLD, [652_000, 6_862_000])).toThrow(/WGS 84/);
});

test("a tile and the tiles over what it shows agree", () => {
  expect(isTile({ z: 3, x: 7, y: 7 })).toBe(true);
  expect(isTile({ z: 3, x: 8, y: 0 })).toBe(false);
  expect(isTile({ z: DEEPEST + 1, x: 0, y: 0 })).toBe(false);
  expect(isTile({ z: 1.5, x: 0, y: 0 })).toBe(false);
  const { left, right, top, bottom } = tilesOver(
    { ...boxOfTile({ z: 5, x: 9, y: 4 }), w: 0, h: 0 },
    5,
  );
  // its corner lies over the edge: the tiles beside it show it too
  expect([left, right, top, bottom]).toEqual([8, 9, 3, 4]);
});

test("a shape is packed and comes back as it was, holes too", () => {
  const rings = [
    { at: [0, 0, WIDE - 1, 0, WIDE - 1, WIDE - 1] },
    { at: [5, 5, 300, 7, 9, 70_000], hole: true },
    { at: [1, 2] },
  ];
  expect(unpack(pack(rings))).toEqual(rings);
});

test("whatever touches a cell is found by the cells it stands in", () => {
  const cells = new Cells(12);
  // numbers that look like chance and are the same in each run
  let seed = 7;
  const next = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let i = 0; i < 2000; i++) {
    const [x, y, size] = [next(WIDE), next(WIDE), 2 ** next(28)];
    const edges = { x, y, r: Math.min(WIDE - 1, x + next(size) + 1), b: Math.min(WIDE - 1, y + 1) };
    const own = cells.of(edges);
    expect(own.length).toBeGreaterThan(0);
    expect(own.length).toBeLessThanOrEqual(4);
    const z = next(17);
    const side = WIDE / 2 ** z;
    const at = [Math.floor(next(edges.r - x + 1) + x), y].map((v) => Math.floor(v / side));
    const ranges = [...cells.ranges(z, at[0] as number, at[1] as number)];
    expect(own.some((cell) => ranges.some(([from, to]) => cell >= from && cell < to))).toBe(true);
  }
});

test("a file cut anywhere gives the same features, and one that ends too early is said", () => {
  const text = `{"type":"FeatureCollection","name":"a \\"[features]{","features":[\n${[
    feature("Point", [1, 2], { name: 'é } ] " {' }),
    feature("LineString", [
      [1, 2],
      [3, 4],
    ]),
  ].join(",\n")}\n],"more":[1]}`;
  const bytes = new TextEncoder().encode(text);
  const read = (by: number) => {
    const features = new Features();
    const out: string[] = [];
    for (let i = 0; i < bytes.length; i += by) out.push(...features.push(bytes.slice(i, i + by)));
    out.push(...features.end());
    return { out, head: features.head, tail: features.tail };
  };
  const whole = read(bytes.length);
  expect(whole.out.map((one) => JSON.parse(one).geometry.type)).toEqual(["Point", "LineString"]);
  expect(JSON.parse(whole.out[0] as string).properties.name).toBe('é } ] " {');
  for (const by of [1, 2, 7, 50]) expect(read(by)).toEqual(whole);
  const short = new Features();
  for (const _ of short.push(bytes.slice(0, 90)));
  expect(() => [...short.end()]).toThrow(Unread);
});

const cut = (
  all: { shape: Shape; looks?: object; v?: string }[],
  tile: { z: number; x: number; y: number },
) => {
  const cutter = new Cutter(tile, { plain: true });
  for (const [i, { shape, looks = {}, v }] of all.entries())
    cutter.add({ id: i + 1, edges: edgesOf(shape.rings), shape, looks, ...(v && { v }) } as never);
  const { layers } = new VectorTile(new PbfReader(cutter.bytes()));
  const of = (name: string) =>
    Array.from({ length: layers[name]?.length ?? 0 }, (_, i) => layers[name]?.feature(i));
  return { areas: of("f0"), lines: of("l0"), points: of("g0") };
};

test("a map's tile says a shape's id and value, and its looks only where the file does", () => {
  const ring = [
    [0, 0],
    [40, 0],
    [40, 40],
    [0, 40],
    [0, 0],
  ];
  const { areas, lines } = cut(
    [
      { shape: shaped("Polygon", [ring]), v: "park" },
      { shape: shaped("LineString", ring), looks: { stroke: "#ff0000", width: 3 } },
    ],
    { z: 0, x: 0, y: 0 },
  );
  expect(areas.map((its) => its?.properties)).toEqual([{ id: "1", v: "park" }]);
  expect(lines.at(-1)?.properties).toEqual({ id: "2", c: "#ff0000", w: 3 });
});

test("several points in one are one shape, seen at each of its places", () => {
  const { points } = cut(
    [
      {
        shape: shaped("MultiPoint", [
          [0, 0],
          [90, 40],
          [-90, -40],
        ]),
      },
    ],
    { z: 0, x: 0, y: 0 },
  );
  expect(points.map((its) => [its?.type, its?.properties.id])).toEqual([
    [1, "1"],
    [1, "1"],
    [1, "1"],
  ]);
});

test("areas too small to see are summed up: many of them don't vanish", () => {
  const small = Array.from({ length: 4000 }, (_, i) => {
    const [x, y] = [(i % 80) * 0.05, Math.floor(i / 80) * 0.05];
    const ring = [
      [x, y],
      [x + 0.04, y],
      [x + 0.04, y + 0.04],
      [x, y + 0.04],
      [x, y],
    ];
    return { shape: shaped("Polygon", [ring]) };
  });
  const { areas } = cut(small, { z: 3, x: 4, y: 3 });
  expect(areas.length).toBeGreaterThan(10);
  expect(areas.length).toBeLessThan(small.length / 2);
});

test("what is done to one file waits for what was begun before, other files don't", async () => {
  const turns = new Turns();
  const said: string[] = [];
  let go = () => {};
  const first = turns.take("a", () =>
    new Promise<void>((done) => (go = done)).then(() => void said.push("a1")),
  );
  const second = turns.take("a", async () => void said.push("a2"));
  await turns.take("b", async () => void said.push("b"));
  expect(said).toEqual(["b"]);
  go();
  await Promise.all([first, second]);
  expect(said).toEqual(["b", "a1", "a2"]);
});
