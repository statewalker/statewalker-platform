// A vector tile of very many shapes: cut from them where they are few, and far out made of the four
// tiles below it, so that no tile costs more than some thousand shapes, however many there are.

import { VectorTile } from "@mapbox/vector-tile";
import { fromGeojsonVt } from "@maplibre/vt-pbf";
import { clipPolygon, clipPolyline } from "lineclip";
import { PbfReader } from "pbf";
import { dotAt } from "./dot.js";
import type { Looks } from "./geojson.js";
import { type Edges, type Shape, WIDE } from "./rings.js";
import { type Tile, ZOOM } from "./square.js";

/** Parts of a tile's side, and of a pixel. */
const EXTENT = 8192;
const PIXEL = EXTENT / 512;
/** What is cut lies over the tile's edge by so much. */
const OVER = 8 * PIXEL;
/** What is smaller is drawn together: one square of this size stands for several shapes. */
const DUST = 2.5 * PIXEL;
/** What is nearer to the line of the others than this is left out. */
const NEAR = 0.4 * PIXEL;
/** An area has a line of its own from this size on. */
const LINED = 6 * PIXEL;
/** How near a point is to another one that stands for both. */
const APART = 3 * PIXEL;
const LETTER = 12;

/** How shapes look of which the file says nothing. */
const AREA = { fill: "#c9d8ea", stroke: "#6a86a8", width: 1 };
const LINE = { stroke: "#47698f", width: 2 };
const POINT = { fill: "#c2452d" };
const PLAIN = { area: AREA, line: LINE, point: POINT };
/** All that says how a shape looks. */
export const seenAs = ({ form }: Shape, looks: Looks): Looks => ({ ...PLAIN[form], ...looks });

export interface Seen {
  id: number;
  edges: Edges;
  shape: Shape;
  looks: Looks;
  /** The value of the property that is asked for. */
  v?: string | number | null | undefined;
}
type Tags = Record<string, string | number>;
type Pair = [number, number];
interface Feature {
  type: 1 | 2 | 3;
  geometry: Pair[] | Pair[][];
  tags: Tags;
}

/** Douglas and Peucker's way, on x, y, x, y … */
function simplified(at: readonly number[]): number[] {
  const count = at.length / 2;
  if (count < 4) return at as number[];
  const keep = new Uint8Array(count);
  keep[0] = keep[count - 1] = 1;
  const stack = [0, count - 1];
  while (stack.length) {
    const b = stack.pop() as number;
    const a = stack.pop() as number;
    const [ax, ay] = [at[2 * a] as number, at[2 * a + 1] as number];
    const [dx, dy] = [(at[2 * b] as number) - ax, (at[2 * b + 1] as number) - ay];
    const long = dx * dx + dy * dy;
    let [most, far] = [NEAR * NEAR, 0];
    for (let i = a + 1; i < b; i++) {
      let [x, y] = [(at[2 * i] as number) - ax, (at[2 * i + 1] as number) - ay];
      const t = long ? Math.max(0, Math.min(1, (x * dx + y * dy) / long)) : 0;
      x -= dx * t;
      y -= dy * t;
      const d = x * x + y * y;
      if (d > most) [most, far] = [d, i];
    }
    if (!far) continue;
    keep[far] = 1;
    stack.push(a, far, far, b);
  }
  return at.filter((_, i) => keep[i >> 1]);
}

const EDGE: [number, number, number, number] = [-OVER, -OVER, EXTENT + OVER, EXTENT + OVER];
const whole = (points: readonly Pair[]) =>
  points.map(([x, y]): Pair => [Math.round(x), Math.round(y)]);

/** What becomes a tile. */
export class Cutter {
  /** Parts of the tile in one of the square's. */
  readonly #k: number;
  readonly #left: number;
  readonly #top: number;
  /** Pixels in a unit. */
  readonly #zoom: number;
  /** How large a point is, in pixels. */
  readonly #dotSize: number;
  #dust = 0;
  #dots = new Set<number>();
  readonly #layers: Record<"f0" | "l0" | "g0" | "t0", { features: Feature[] }> = {
    f0: { features: [] },
    l0: { features: [] },
    g0: { features: [] },
    t0: { features: [] },
  };

  /** Only some of the shapes come: each of them is seen, however small. */
  readonly rough: boolean;
  /** A tile of a map: it says how a shape looks only where the file does, with widths in pixels, and a
   * point is a point. Else all is as it is drawn. */
  readonly plain: boolean;

  constructor({ z, x, y }: Tile, { rough = false, plain = false } = {}) {
    this.rough = rough;
    this.plain = plain;
    this.#k = (EXTENT * 2 ** z) / WIDE;
    this.#left = x * EXTENT;
    this.#top = y * EXTENT;
    this.#zoom = 2 ** (z - ZOOM);
    this.#dotSize = dotAt(this.#zoom);
  }

  #square(tags: Tags, x: number, y: number, size: number): void {
    this.#dust += size;
    if (this.#dust < DUST * DUST && !this.rough) return;
    this.#dust = this.rough ? 0 : this.#dust - DUST * DUST;
    const [l, t] = [Math.round(x), Math.round(y)];
    const ring: Pair[] = [
      [l, t],
      [l + DUST, t],
      [l + DUST, t + DUST],
      [l, t + DUST],
      [l, t],
    ];
    this.#layers.f0.features.push({ type: 3, geometry: [ring], tags });
  }

  #dot(tags: Tags, x: number, y: number): boolean {
    const own = Math.floor(x / APART) * 65536 + Math.floor(y / APART);
    if (this.#dots.has(own)) return false;
    this.#dots.add(own);
    if (this.plain) {
      this.#layers.g0.features.push({ type: 1, geometry: whole([[x, y]]), tags });
      return true;
    }
    const r = (this.#dotSize * PIXEL) / 2;
    const ring = Array.from({ length: 13 }, (_, i): Pair => {
      const turn = (i % 12) * (Math.PI / 6);
      return [Math.round(x + r * Math.cos(turn)), Math.round(y + r * Math.sin(turn))];
    });
    this.#layers.g0.features.push({ type: 3, geometry: [ring], tags });
    return true;
  }

  #name(id: string, t: string, x: number, y: number): void {
    // in one tile only
    if (x < 0 || y < 0 || x >= EXTENT || y >= EXTENT) return;
    this.#layers.t0.features.push({
      type: 1,
      geometry: whole([[x, y]]),
      tags: this.plain
        ? { id, t }
        : { id, c: "#1f2933", o: 1, t, z: LETTER / this.#zoom, r: 0, b: 0, e: 0 },
    });
  }

  add({ id: number, edges, shape, looks, v }: Seen): void {
    const id = String(number);
    const k = this.#k;
    const [l, t] = [edges.x * k - this.#left, edges.y * k - this.#top];
    const [r, b] = [edges.r * k - this.#left, edges.b * k - this.#top];
    const { fill, stroke, width = 1, opacity: o = 1, name } = seenAs(shape, looks);
    const tags = (c: string | undefined, own: boolean): Tags =>
      this.plain
        ? {
            id,
            ...(c !== undefined && own && { c }),
            ...(looks.opacity !== undefined && { o }),
            ...(v !== undefined &&
              v !== null && { v: typeof v === "string" ? v.slice(0, 200) : v }),
          }
        : { id, c: c as string, o };
    const inner = tags(fill, looks.fill !== undefined);
    const reach = shape.form === "point" ? OVER : OVER / 2;
    if (r < -reach || l > EXTENT + reach || b < -reach || t > EXTENT + reach) return;
    if (shape.form === "point") {
      let first = true;
      for (const { at } of this.plain ? shape.rings : []) {
        const [px, py] = [(at[0] as number) * k - this.#left, (at[1] as number) * k - this.#top];
        if (px < -OVER || px > EXTENT + OVER || py < -OVER || py > EXTENT + OVER) continue;
        if (this.#dot(inner, px, py) && name && first && this.#zoom >= 1 / 8)
          this.#name(id, name, px, py);
        first = false;
      }
      if (!this.plain && this.#dot(inner, l, t) && name && this.#zoom >= 1 / 8)
        this.#name(id, name, l, t + this.#dotSize * PIXEL * 1.1);
      return;
    }
    const [wide, high] = [r - l, b - t];
    const area = shape.form === "area";
    const filled = area && !!fill && fill !== "none";
    if (area && wide * high < DUST * DUST) {
      if (filled) this.#square(inner, l, t, wide * high);
      return;
    }
    if (Math.max(wide, high) < DUST) return;
    const over = l < -OVER || r > EXTENT + OVER || t < -OVER || b > EXTENT + OVER;
    const lined = !!stroke && stroke !== "none" && width > 0;
    const edged = lined && (!area || Math.max(wide, high) >= LINED);
    const areas: Pair[][] = [];
    const lines: Pair[][] = [];
    let holder = false;
    for (const { at, hole } of shape.rings) {
      const own = simplified(at.map((v, i) => v * k - (i % 2 ? this.#top : this.#left)));
      const points: Pair[] = [];
      for (let i = 0; i < own.length; i += 2) points.push([own[i] as number, own[i + 1] as number]);
      if (area && (points.length < 3 || (hole && !holder))) {
        if (!hole) holder = false;
        continue;
      }
      if (filled) {
        const piece = over ? clipPolygon(points, EDGE) : points;
        if (!hole) holder = piece.length > 2;
        if (piece.length > 2) {
          const ring = whole(piece);
          ring.push(ring[0] as Pair);
          areas.push(ring);
        }
      } else if (!hole) holder = true;
      if (!edged) continue;
      const line = area ? [...points, points[0] as Pair] : points;
      for (const piece of over ? clipPolyline(line, EDGE) : [line])
        if (piece.length > 1) lines.push(whole(piece));
    }
    if (areas.length)
      this.#layers.f0.features.push({
        type: 3,
        geometry: areas,
        tags: inner,
      });
    if (lines.length)
      this.#layers.l0.features.push({
        type: 2,
        geometry: lines,
        tags: {
          ...tags(stroke, looks.stroke !== undefined),
          ...(!this.plain
            ? { w: width / this.#zoom }
            : looks.width !== undefined && { w: looks.width }),
        },
      });
    if (area && name && wide > name.length * 0.6 * LETTER * PIXEL && high > 1.4 * LETTER * PIXEL)
      this.#name(id, name, (l + r) / 2, (t + b) / 2);
  }

  /** What the tile below at (i, j) shows, half as large. What lies over its edge was cut there:
   * answers the shapes to be added whole. */
  below(tile: Uint8Array, i: number, j: number): Set<string> {
    const cutOff = new Set<string>();
    const { layers } = new VectorTile(new PbfReader(tile));
    for (const name of ["f0", "l0", "g0"] as const) {
      const layer = layers[name];
      for (let n = 0; n < (layer?.length ?? 0); n++) {
        const feature = layer?.feature(n);
        if (!feature) continue;
        const tags = feature.properties as Tags;
        const id = tags.id as string;
        if (cutOff.has(id)) continue;
        const rings = feature.loadGeometry();
        let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const ring of rings)
          for (const p of ring) {
            if (p.x < l) l = p.x;
            if (p.x > r) r = p.x;
            if (p.y < t) t = p.y;
            if (p.y > b) b = p.y;
          }
        // the tile beside it has it
        if (r < 0 || b < 0 || l >= EXTENT || t >= EXTENT) continue;
        const own = l >= 0 && t >= 0 && r < EXTENT && b < EXTENT;
        const [x, y] = [(l + i * EXTENT) / 2, (t + j * EXTENT) / 2];
        const [mx, my] = [(l + r) / 2, (t + b) / 2];
        const inside = mx >= 0 && my >= 0 && mx < EXTENT && my < EXTENT;
        if (name === "g0") {
          if (inside) this.#dot(tags, (mx + i * EXTENT) / 2, (my + j * EXTENT) / 2);
          continue;
        }
        const [wide, high] = [(r - l) / 2, (b - t) / 2];
        if (name === "f0" && wide * high < DUST * DUST) {
          if (inside) this.#square(tags, x, y, wide * high);
          continue;
        }
        if (Math.max(wide, high) < DUST) continue;
        if (!own) {
          cutOff.add(id);
          continue;
        }
        const geometry: Pair[][] = [];
        for (const ring of rings) {
          const at = simplified(
            ring.flatMap((p) => [(p.x + i * EXTENT) / 2, (p.y + j * EXTENT) / 2]),
          );
          const points: Pair[] = [];
          for (let m = 0; m < at.length; m += 2)
            points.push([Math.round(at[m] as number), Math.round(at[m + 1] as number)]);
          if (points.length > (name === "f0" ? 3 : 1)) geometry.push(points);
          // its holes would be areas without it
          else if (name === "f0" && !geometry.length) break;
        }
        if (!geometry.length) continue;
        this.#layers[name].features.push({
          type: name === "f0" ? 3 : 2,
          geometry,
          // as thick on the screen as it was
          tags: name === "l0" && !this.plain ? { ...tags, w: (tags.w as number) * 2 } : tags,
        });
      }
    }
    return cutOff;
  }

  bytes(): Uint8Array {
    const layers = Object.fromEntries(
      Object.entries(this.#layers).filter(([, { features }]) => features.length),
    );
    return fromGeojsonVt(layers as never, { version: 2, extent: EXTENT });
  }
}
