// Vector tiles (MVT) of a drawing, which lies in the middle of the square of
// @statewalker/geo.shape-tiles.

import { fromGeojsonVt } from "@maplibre/vt-pbf";
import {
  boxOfTile,
  clipPolygon,
  clipPolyline,
  OVER,
  SIDE,
  type Tile,
} from "@statewalker/geo.shape-tiles";

import type { Point } from "./matrix.js";
import { type Part, partsOf } from "./parts.js";
import type { Scene } from "./scene.js";
import type { Dealt, Placed } from "./slots.js";

/** Parts of a tile's side that are told apart. */
const EXTENT = 8192;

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
