// The squares of a map, and their numbers in a PMTiles file: one Hilbert curve a zoom, each after the
// one before. A square with all those below it at some zoom is one stretch of the curve, so a box is few
// stretches, however many tiles it has.

import { zxyToTileId } from "pmtiles";
import type { Box } from "./api.js";

/** The furthest north and south that a square map of the world shows. */
export const TOP = 85.0511;

const clamp = (n: number, least: number, most: number) => Math.min(most, Math.max(least, n));
const column = (lon: number, z: number) =>
  clamp(Math.floor(((lon + 180) / 360) * 2 ** z), 0, 2 ** z - 1);
const line = (lat: number, z: number) => {
  const sin = Math.sin((clamp(lat, -TOP, TOP) * Math.PI) / 180);
  return clamp(
    Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** z),
    0,
    2 ** z - 1,
  );
};

/** The columns and lines of the tiles that `box` touches at zoom `z`. */
export const tilesOf = ([west, south, east, north]: Box, z: number) => ({
  x0: column(west, z),
  x1: column(east, z),
  y0: line(north, z),
  y1: line(south, z),
});

/** Whether a tile has something of `box`. */
export function touches(box: Box, z: number, x: number, y: number): boolean {
  const { x0, x1, y0, y1 } = tilesOf(box, z);
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

export const contains = (outer: Box, inner: Box) =>
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

/** `box` put right: its numbers in the world, in their order; undefined when it has no area. */
export function soundBox(box: readonly number[]): Box | undefined {
  if (box.length !== 4 || !box.every(Number.isFinite)) return undefined;
  const [a, b, c, d] = box as Box;
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  const out: Box = [
    round(clamp(Math.min(a, c), -180, 180)),
    round(clamp(Math.min(b, d), -TOP, TOP)),
    round(clamp(Math.max(a, c), -180, 180)),
    round(clamp(Math.max(b, d), -TOP, TOP)),
  ];
  return out[0] < out[2] && out[1] < out[3] ? out : undefined;
}

/** How many tiles `box` touches, from the whole world's to those of zoom `detail`. */
export function countOf(box: Box, detail: number): number {
  let tiles = 0;
  for (let z = 0; z <= detail; z++) {
    const { x0, x1, y0, y1 } = tilesOf(box, z);
    tiles += (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  return tiles;
}

/** The stretches `[from, to)` of tile numbers that `box` is, in their order. */
export function stretchesOf(box: Box, detail: number): [number, number][] {
  const out: [number, number][] = [];
  for (let z = 0; z <= detail; z++) {
    const { x0, x1, y0, y1 } = tilesOf(box, z);
    const first = zxyToTileId(z, 0, 0);
    const visit = (depth: number, qx: number, qy: number) => {
      const size = 2 ** (z - depth);
      const ax = qx * size;
      const ay = qy * size;
      if (ax > x1 || ay > y1 || ax + size - 1 < x0 || ay + size - 1 < y0) return;
      if (ax >= x0 && ay >= y0 && ax + size - 1 <= x1 && ay + size - 1 <= y1) {
        const length = size * size;
        const from = first + Math.floor((zxyToTileId(z, ax, ay) - first) / length) * length;
        out.push([from, from + length]);
        return;
      }
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const)
        visit(depth + 1, qx * 2 + dx, qy * 2 + dy);
    };
    visit(0, 0, 0);
  }
  out.sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const [from, to] of out) {
    const last = joined.at(-1);
    if (last && last[1] === from) last[1] = to;
    else joined.push([from, to]);
  }
  return joined;
}
