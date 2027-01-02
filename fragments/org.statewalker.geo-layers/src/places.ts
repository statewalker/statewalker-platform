// Where shapes are, exactly: the tables find them by the box around them alone. All is in parts of the
// square (@statewalker/geo.shape-tiles), as the tables hold it.

import {
  clipPolyline,
  type Edges,
  FINE,
  type Shape,
  SIDE,
  there,
  WORLD,
} from "@statewalker/geo.shape-tiles";
import type { GeoBox } from "./api.js";

type At = readonly [x: number, y: number];

/** Meters in a part at this height of the square. */
const EARTH = 40_075_016.69;
const metersAt = (y: number) => {
  const v = y / FINE / SIDE - 0.5;
  return EARTH / Math.cosh(2 * Math.PI * v) / (SIDE * FINE);
};

export const placeAt = (at: readonly number[]): At => there(WORLD, at);
export function edgesOfBox([w, s, e, n]: GeoBox): Edges {
  const [x, y] = placeAt([Math.min(w, e), Math.max(s, n)]);
  const [r, b] = placeAt([Math.max(w, e), Math.min(s, n)]);
  return { x, y, r, b };
}
export function edgesAround(at: readonly number[], meters: number): Edges {
  const [x, y] = placeAt(at);
  // a part is the fewest meters where it is farthest from the equator
  const by = meters / metersAt(y);
  const far = meters / Math.min(metersAt(Math.max(0, y - by)), metersAt(y + by));
  return { x: x - far, y: y - far, r: x + far, b: y + far };
}

const pairs = (at: readonly number[], closed: boolean) => {
  const out: [number, number][] = [];
  for (let i = 0; i < at.length; i += 2) out.push([at[i] as number, at[i + 1] as number]);
  if (closed && out[0]) out.push(out[0]);
  return out;
};

/** Whether a place lies in an area, and in none of its holes. */
function holds({ rings }: Shape, [x, y]: At): boolean {
  let inside = false;
  for (const { at } of rings)
    for (let i = 0, j = at.length - 2; i < at.length; j = i, i += 2) {
      const [ax, ay] = [at[i] as number, at[i + 1] as number];
      const [bx, by] = [at[j] as number, at[j + 1] as number];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
}

/** Whether some of the shape is in the box. */
export function touches(shape: Shape, { x, y, r, b }: Edges): boolean {
  if (shape.form === "point")
    return shape.rings.some(({ at: [p = 0, q = 0] }) => p >= x && p <= r && q >= y && q <= b);
  const area = shape.form === "area";
  // a box without a size has no inside to be cut to
  const edges: [number, number, number, number] = [x - 0.5, y - 0.5, r + 0.5, b + 0.5];
  return (
    shape.rings.some(({ at }) => clipPolyline(pairs(at, area), edges).length > 0) ||
    (area && holds(shape, [x, y]))
  );
}

/** Meters from a place to the nearest of the shape; 0 in an area. */
export function metersTo(shape: Shape, at: At): number {
  const [x, y] = at;
  const area = shape.form === "area";
  if (area && holds(shape, at)) return 0;
  let least = Number.POSITIVE_INFINITY;
  let middle = y;
  for (const ring of shape.rings) {
    const all = pairs(ring.at, area);
    for (const [i, [ax, ay]] of all.entries()) {
      const [bx, by] = all[i + 1] ?? [ax, ay];
      const [dx, dy] = [bx - ax, by - ay];
      const long = dx * dx + dy * dy;
      const t = long ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
      const far = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (far < least) [least, middle] = [far, ay + dy * t];
    }
  }
  return least * metersAt((y + middle) / 2);
}
