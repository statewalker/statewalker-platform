// Shapes as the tables hold them: whole numbers on a fine square, packed; and the cells of that
// square that say where each is. A Durable Object's database has no index of places of its own.

import { type Box, type Matrix, at as placed } from "../model/matrix.js";
import { SIDE } from "../model/tiles.js";

/** Parts of a unit that are told apart. */
export const FINE = 256;
/** The square's side in these parts. */
export const WIDE = SIDE * FINE;

/** A line, or the edge of an area, which ends where it began without saying so: x, y, x, y … */
export interface Ring {
  at: number[];
  /** A hole in the last one before it that is none. */
  hole?: boolean;
}
export type Form = "point" | "line" | "area";
export const FORMS: readonly Form[] = ["point", "line", "area"];
export interface Shape {
  form: Form;
  rings: Ring[];
}
/** From the left and the top to the right and the bottom, in parts. */
export interface Edges {
  x: number;
  y: number;
  r: number;
  b: number;
}

/** Each number as the way from the one before, so that most take one or two bytes. */
export function pack(rings: readonly Ring[]): Uint8Array {
  const out: number[] = [];
  const put = (v: number) => {
    let n = v < 0 ? -v * 2 - 1 : v * 2;
    while (n > 127) {
      out.push((n % 128) | 128);
      n = Math.floor(n / 128);
    }
    out.push(n);
  };
  let [x, y] = [0, 0];
  for (const { at, hole } of rings) {
    put(at.length + (hole ? 1 : 0));
    for (let i = 0; i < at.length; i += 2) {
      put((at[i] as number) - x);
      put((at[i + 1] as number) - y);
      x = at[i] as number;
      y = at[i + 1] as number;
    }
  }
  return new Uint8Array(out);
}
export function unpack(data: ArrayBuffer | Uint8Array): Ring[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const out: Ring[] = [];
  let [i, x, y] = [0, 0, 0];
  const get = () => {
    let [n, k, c] = [0, 1, 0];
    do {
      c = bytes[i++] as number;
      n += (c & 127) * k;
      k *= 128;
    } while (c & 128);
    return n % 2 ? -(n + 1) / 2 : n / 2;
  };
  while (i < bytes.length) {
    const head = get();
    const at: number[] = [];
    for (let left = head >> 1; left > 0; left--) {
      x += get();
      y += get();
      at.push(x, y);
    }
    out.push(head % 2 ? { at, hole: true } : { at });
  }
  return out;
}

export function edgesOf(rings: readonly Ring[]): Edges {
  let [x, y, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { at } of rings)
    for (let i = 0; i < at.length; i += 2) {
      const [p, q] = [at[i] as number, at[i + 1] as number];
      if (p < x) x = p;
      if (p > r) r = p;
      if (q < y) y = q;
      if (q > b) b = q;
    }
  return { x, y, r, b };
}

/** A place of the drawing in parts of the square, and back. */
export const part = (v: number) => Math.round((v + SIDE / 2) * FINE);
export const unit = (v: number) => v / FINE - SIDE / 2;
export const edgesIn = ({ x, y, w, h }: Box): Edges => ({
  x: part(x),
  y: part(y),
  r: part(x + w),
  b: part(y + h),
});
export const boxOfEdges = ({ x, y, r, b }: Edges): Box => ({
  x: unit(x),
  y: unit(y),
  w: (r - x) / FINE,
  h: (b - y) / FINE,
});
export const within = ({ x, y, r, b }: Edges) => x >= 0 && y >= 0 && r < WIDE && b < WIDE;

/** The same shape where `m` puts it. */
export const carried = (rings: readonly Ring[], m: Matrix): Ring[] =>
  rings.map(({ at, hole }) => {
    const out: number[] = [];
    for (let i = 0; i < at.length; i += 2) {
      const p = placed(m, unit(at[i] as number), unit(at[i + 1] as number));
      out.push(part(p.x), part(p.y));
    }
    return { at: out, ...(hole && { hole }) };
  });

// ---- where they are ----------------------------------------------------------------------------

/** The smallest cells are so many halvings of the square: 32 units. */
export const DEEP = 15;
const LEVEL = 4 ** DEEP;

/** Cells along one line that stays near itself: all that lie in a larger one follow one another. */
const spread = (v: number) => {
  let out = 0;
  for (let i = 0; i < DEEP; i++) out |= ((v >> i) & 1) << (2 * i);
  return out;
};
const numbered = (level: number, x: number, y: number) => level * LEVEL + spread(x) + 2 * spread(y);

/** The level whose cells are about as large as a shape of this size. */
export const levelOf = ({ x, y, r, b }: Edges) =>
  Math.max(0, Math.min(DEEP, Math.floor(Math.log2(WIDE / (Math.max(1, r - x, b - y) * 1.1)))));

/** The cells that a shape stands in: those of its level that it touches, one to four. */
export function cellsOf(edges: Edges): number[] {
  const level = levelOf(edges);
  const side = WIDE / 2 ** level;
  // its line reaches over its edge a little
  const over = side / 64;
  const place = (v: number) => Math.max(0, Math.min(2 ** level - 1, Math.floor(v / side)));
  const out: number[] = [];
  for (let x = place(edges.x - over); x <= place(edges.r + over); x++)
    for (let y = place(edges.y - over); y <= place(edges.b + over); y++)
      out.push(numbered(level, x, y));
  return out;
}

/** Where to look for all that may touch the cell (z, x, y): in the larger ones around it and in the
 * smaller ones in it, the largest shapes first. From the first number to before the second. */
export function* rangesOf(
  z: number,
  x: number,
  y: number,
  [first, last]: readonly [first: number, last: number] = [0, DEEP],
): Generator<[number, number]> {
  const d = Math.min(z, DEEP);
  const [cx, cy] = [x >> (z - d), y >> (z - d)];
  const own = numbered(d, cx, cy) - d * LEVEL;
  for (let level = first; level <= Math.min(last, DEEP); level++) {
    if (level <= d) {
      const cell = numbered(level, cx >> (d - level), cy >> (d - level));
      yield [cell, cell + 1];
    } else {
      const many = 4 ** (level - d);
      yield [level * LEVEL + own * many, level * LEVEL + (own + 1) * many];
    }
  }
}

/** The cells, no more than four, that together hold `edges`. */
export function cellsOver(edges: Edges): [z: number, x: number, y: number][] {
  const size = Math.max(1, edges.r - edges.x, edges.b - edges.y);
  const z = Math.max(0, Math.min(DEEP, Math.floor(Math.log2(WIDE / size))));
  const side = WIDE / 2 ** z;
  const place = (v: number) => Math.max(0, Math.min(2 ** z - 1, Math.floor(v / side)));
  const out: [number, number, number][] = [];
  for (let x = place(edges.x); x <= place(edges.r); x++)
    for (let y = place(edges.y); y <= place(edges.b); y++) out.push([z, x, y]);
  return out;
}
