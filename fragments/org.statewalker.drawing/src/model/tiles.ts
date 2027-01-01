// Vector tiles (MVT) of a drawing. It lies in the middle of a flat square, `SIDE` units wide, which
// zoom 0 shows in one tile of 512 pixels: at zoom 11 a unit is a pixel.

import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { clipPolygon, clipPolyline } from "lineclip";
import type { Box, Point } from "./matrix.js";
import { type Part, partsOf } from "./parts.js";
import type { Scene } from "./scene.js";
import type { Dealt, Placed } from "./slots.js";

export const SIDE = 2 ** 20;
/** Where a unit of the drawing is a pixel. */
export const ZOOM = Math.log2(SIDE / 512);
/** The last zoom that has tiles of its own: closer, these are drawn larger. */
export const DEEPEST = 18;
/** Parts of a tile's side that are told apart. */
const EXTENT = 8192;
/** What is cut lies over the tile's edge by an eighth of it, so that no edge is seen. */
const OVER = 1 / 8;

export interface Tile {
  z: number;
  x: number;
  y: number;
}
export const nameOfTile = ({ z, x, y }: Tile) => `${z}/${x}/${y}`;

/** Whether there is such a tile. */
export const isTile = ({ z, x, y }: Tile): boolean =>
  [z, x, y].every((n) => Number.isInteger(n) && n >= 0) && z <= DEEPEST && x < 2 ** z && y < 2 ** z;

/** What a tile shows, with what it takes over its edges. */
export function boxOfTile({ z, x, y }: Tile): Box {
  const side = SIDE / 2 ** z;
  const over = side * OVER;
  return {
    x: x * side - SIDE / 2 - over,
    y: y * side - SIDE / 2 - over,
    w: side + 2 * over,
    h: side + 2 * over,
  };
}

/** The tiles at zoom `z` that show some of `box`: the first and the last, across and down. */
export function tilesOver(box: Box, z: number) {
  const side = SIDE / 2 ** z;
  const place = (v: number) => Math.max(0, Math.min(2 ** z - 1, Math.floor((v + SIDE / 2) / side)));
  const over = side * OVER;
  return {
    left: place(box.x - over),
    right: place(box.x + box.w + over),
    top: place(box.y - over),
    bottom: place(box.y + box.h + over),
  };
}

type Pair = [number, number];
interface Feature {
  type: 1 | 2 | 3;
  geometry: Pair[] | Pair[][];
  tags: Record<string, string | number>;
}

/** A tile of `scene`, as it was dealt. Its layers are named by what they are drawn with and their
 * slot: `f0`, `l0`, `g0`, `t0`, `f1`, …; each feature says whose it is (`id`). */
export function cut(scene: Scene, dealt: Dealt, tile: Tile): Uint8Array {
  const side = SIDE / 2 ** tile.z;
  /** Pixels in a unit, and parts of the tile. */
  const k = 512 / side;
  const fine = EXTENT / side;
  const [left, top] = [tile.x * side - SIDE / 2, tile.y * side - SIDE / 2];
  const near = EXTENT * OVER;
  const to = (p: Point): Pair => [(p.x - left) * fine, (p.y - top) * fine];
  const whole = (points: readonly Pair[]) =>
    points.map(([x, y]): Pair => [Math.round(x), Math.round(y)]);
  const around = (by: number): [number, number, number, number] => [
    -by,
    -by,
    EXTENT + by,
    EXTENT + by,
  ];
  const layers: Record<string, { features: Feature[] }> = {};

  const shapeOf = (part: Part): Pick<Feature, "type" | "geometry"> | undefined => {
    if (part.pass === "t") {
      // a word is in one tile only, and one too small to be seen in none
      const [x, y] = to(part.at);
      if (x < 0 || y < 0 || x >= EXTENT || y >= EXTENT || part.paint.z * k < 0.6) return undefined;
      return { type: 1, geometry: whole([[x, y]]) };
    }
    const geometry: Pair[][] = [];
    if (part.pass === "l") {
      const by = near + (part.paint.w * fine) / 2 + 16;
      for (const line of part.lines)
        for (const piece of clipPolyline(line.map(to), around(by)))
          if (piece.length > 1) geometry.push(whole(piece));
      return { type: 2, geometry };
    }
    for (const area of part.areas)
      for (const [i, ring] of area.entries()) {
        const piece = clipPolygon(ring.map(to), around(near));
        if (piece.length < 3) {
          // its holes would be areas without it
          if (i === 0) break;
          continue;
        }
        const closed = whole(piece);
        closed.push(closed[0] as Pair);
        geometry.push(closed);
      }
    return { type: 3, geometry };
  };
  const put = ({ id, slot }: Placed, part: Part) => {
    const shape = shapeOf(part);
    if (!shape?.geometry.length) return;
    const name = `${part.pass}${slot}`;
    layers[name] ??= { features: [] };
    layers[name].features.push({ ...shape, tags: { id, ...part.paint } });
  };
  for (const placed of dealt.find(boxOfTile(tile))) {
    // less than a quarter of a pixel: nobody sees it
    if (Math.max(placed.box.w, placed.box.h) * k < 0.25) continue;
    for (const part of partsOf(placed.node, scene, k)) put(placed, part);
  }
  return fromGeojsonVt(layers as never, { version: 2, extent: EXTENT });
}
