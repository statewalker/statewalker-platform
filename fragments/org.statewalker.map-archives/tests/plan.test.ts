// A region cut out of the map of the world: which tiles it has, that they are the source's byte for
// byte, and how little of the source is read for it. And the places found by name.

import { PMTiles } from "pmtiles";
import { expect, test } from "vitest";
import type { Box } from "../src/api.js";
import { areaNamed, areasNamed, nameOf } from "../src/areas.js";
import { metadataOf, openSource, planRegion } from "../src/plan.js";
import { countOf, soundBox, stretchesOf, touches } from "../src/world.js";
import { worldFile } from "./world.js";

const open = (bytes: Uint8Array, read?: (n: number) => void) =>
  new PMTiles({
    getKey: () => String(bytes.length),
    getBytes: async (offset, length) => {
      read?.(length);
      return { data: bytes.slice(offset, offset + length).buffer as ArrayBuffer };
    },
  });

test("a region has the source's own tiles, in few requests", async () => {
  const world = await worldFile();
  const asked: number[] = [];
  const read = async (offset: number, length: number) => {
    asked.push(length);
    return world.slice(offset, offset + length);
  };
  const box: Box = [5, 20, 60, 50];
  const source = await openSource(read);
  expect(await metadataOf(source)).toMatchObject({ attribution: "OpenStreetMap" });
  const plan = await planRegion(read, source, box, 7);
  expect(asked.length).toBeLessThan(20);

  const front = await plan.front();
  const file = new Uint8Array(front.length + plan.size);
  file.set(front);
  let at = front.length;
  for (const { offset, length } of plan.ranges) {
    file.set(world.subarray(offset, offset + length), at);
    at += length;
  }
  expect(at).toBe(file.length);
  const [whole, part] = [open(world), open(file)];
  expect(await part.getHeader()).toMatchObject({ minZoom: 0, maxZoom: 7, clustered: true });
  let tiles = 0;
  for (let z = 0; z <= 7; z++)
    for (let x = 0; x < 2 ** z; x++)
      for (let y = 0; y < 2 ** z; y++) {
        const its = await part.getZxy(z, x, y);
        if (!touches(box, z, x, y)) {
          expect(its, `${z}/${x}/${y}`).toBeUndefined();
          continue;
        }
        const theirs = await whole.getZxy(z, x, y);
        expect(its && new Uint8Array(its.data)).toEqual(theirs && new Uint8Array(theirs.data));
        if (its) tiles++;
      }
  expect(plan.tiles).toBe(tiles);
}, 60_000);

test("the sea is one piece, however many tiles it has", async () => {
  const world = await worldFile();
  const read = async (offset: number, length: number) => world.slice(offset, offset + length);
  const plan = await planRegion(read, await openSource(read), [-90, -60, -10, 60], 7);
  expect(plan.tiles).toBeGreaterThan(1000);
  expect(plan.size).toBeLessThan(200);
});

test("no deeper than the source, and nothing where it has nothing", async () => {
  const world = await worldFile(4);
  const read = async (offset: number, length: number) => world.slice(offset, offset + length);
  const source = await openSource(read);
  expect((await planRegion(read, source, [5, 20, 60, 50], 14)).detail).toBe(4);
});

test("a large table of contents goes into tables of its own", async () => {
  const world = await worldFile(8);
  const read = async (offset: number, length: number) => world.slice(offset, offset + length);
  const plan = await planRegion(read, await openSource(read), [0.1, 0.1, 179, 85], 8);
  const front = await plan.front();
  const root = Number(new DataView(front.buffer).getBigUint64(16, true));
  expect(root).toBeLessThanOrEqual(16_384 - 127);
  const file = new Uint8Array(front.length + plan.size);
  file.set(front);
  let at = front.length;
  for (const { offset, length } of plan.ranges) {
    file.set(world.subarray(offset, offset + length), at);
    at += length;
  }
  const [whole, part] = [open(world), open(file)];
  for (const [z, x, y] of [
    [0, 0, 0],
    [8, 128, 0],
    [8, 200, 90],
    [8, 255, 127],
  ] as const)
    expect((await part.getZxy(z, x, y))?.data).toEqual((await whole.getZxy(z, x, y))?.data);
}, 60_000);

test("a box is few stretches, which have as many tiles as it touches", () => {
  const box: Box = [1.4, 48.1, 3.6, 49.3];
  const stretches = stretchesOf(box, 14);
  expect(stretches.reduce((n, [from, to]) => n + to - from, 0)).toBe(countOf(box, 14));
  expect(stretches.length).toBeLessThan(600);
  expect(soundBox([3, 49, 2, 48])).toEqual([2, 48, 3, 49]);
  expect(soundBox([2, 48, 2, 49])).toBeUndefined();
  expect(soundBox([2, 48, Number.NaN, 49])).toBeUndefined();
});

test("places are found by their names in several languages, the larger first", () => {
  expect(areasNamed("paris")[0]).toMatchObject({ name: "Paris", kind: "town", in: "France" });
  expect(areaNamed("Ile de France")).toMatchObject({ name: "Île-de-France", kind: "region" });
  expect(areaNamed("Deutschland")).toMatchObject({ name: "Germany", kind: "country" });
  expect(areaNamed("Москва")?.name).toBe("Moscow");
  expect(areaNamed("World")).toMatchObject({ kind: "world" });
  expect(areaNamed("Berlin, Germany")?.in).toBe("Germany");
  expect(areaNamed("Berlin, France")).toBeUndefined();
  expect(areaNamed("Nowhereville")).toBeUndefined();
  expect(nameOf([2.2, 48.7, 2.5, 49])).toBe("Paris");
  expect(nameOf([2.3, 48.1, 2.31, 48.11])).toBe("Loiret");
  expect(areasNamed("san", 5)).toHaveLength(5);
  // France without what lies across an ocean
  expect(areaNamed("France")?.box[0]).toBeGreaterThan(-6);
});
