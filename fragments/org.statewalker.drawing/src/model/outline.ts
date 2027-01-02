// Outlines: paths of lines and curves, and the same as points.

import type { Point } from "./matrix.js";

export type Op =
  | ["M", number, number]
  | ["L", number, number]
  | ["Q", number, number, number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

/** A corner of a path, with the handles of its curves, from itself. */
export interface Anchor {
  x: number;
  y: number;
  in?: readonly number[];
  out?: readonly number[];
}
/** A piece of a path. */
export interface Piece {
  closed?: boolean;
  points: readonly Anchor[];
}

/** How far the handles of a quarter of a circle are, for a radius of 1. */
const ROUND = 0.5522847498;

export function rectangle(w: number, h: number, r = 0): Op[] {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!k) return [["M", 0, 0], ["L", w, 0], ["L", w, h], ["L", 0, h], ["Z"]];
  const q = k * (1 - ROUND);
  return [
    ["M", k, 0],
    ["L", w - k, 0],
    ["C", w - q, 0, w, q, w, k],
    ["L", w, h - k],
    ["C", w, h - q, w - q, h, w - k, h],
    ["L", k, h],
    ["C", q, h, 0, h - q, 0, h - k],
    ["L", 0, k],
    ["C", 0, q, q, 0, k, 0],
    ["Z"],
  ];
}

export function ellipse(w: number, h: number): Op[] {
  const [a, b] = [w / 2, h / 2];
  const [p, q] = [a * ROUND, b * ROUND];
  return [
    ["M", w, b],
    ["C", w, b + q, a + p, h, a, h],
    ["C", a - p, h, 0, b + q, 0, b],
    ["C", 0, b - q, a - p, 0, a, 0],
    ["C", a + p, 0, w, b - q, w, b],
    ["Z"],
  ];
}

export function pieces(all: readonly Piece[]): Op[] {
  const out: Op[] = [];
  for (const { points, closed } of all) {
    const first = points[0];
    if (!first) continue;
    out.push(["M", first.x, first.y]);
    for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
      const a = points[i - 1] as Anchor;
      const b = points[i % points.length] as Anchor;
      if (a.out || b.in) {
        const [ax = 0, ay = 0] = a.out ?? [];
        const [bx = 0, by = 0] = b.in ?? [];
        out.push(["C", a.x + ax, a.y + ay, b.x + bx, b.y + by, b.x, b.y]);
      } else if (i < points.length) out.push(["L", b.x, b.y]);
    }
    if (closed) out.push(["Z"]);
  }
  return out;
}

export const polygon = (points: readonly Point[]): Op[] =>
  points.length ? [...points.map(({ x, y }, i): Op => [i ? "L" : "M", x, y]), ["Z"]] : [];

/** The path as points, each piece apart; a closed one ends where it begins. `steps`: of a curve. */
export function flat(ops: readonly Op[], steps = 14): Point[][] {
  const out: Point[][] = [];
  let now: Point[] = [];
  let p: Point = { x: 0, y: 0 };
  const go = (x: number, y: number) => {
    p = { x, y };
    now.push(p);
  };
  for (const o of ops) {
    if (o[0] === "M") {
      now = [];
      out.push(now);
      go(o[1], o[2]);
    } else if (o[0] === "L") go(o[1], o[2]);
    else if (o[0] === "Z") {
      if (now[0]) now.push(now[0]);
    } else {
      const a = p;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        if (o[0] === "Q") {
          const [, bx, by, x, y] = o;
          const [p0, p1, p2] = [u * u, 2 * u * t, t * t];
          go(p0 * a.x + p1 * bx + p2 * x, p0 * a.y + p1 * by + p2 * y);
        } else {
          const [, bx, by, cx, cy, x, y] = o;
          const [p0, p1, p2, p3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          go(p0 * a.x + p1 * bx + p2 * cx + p3 * x, p0 * a.y + p1 * by + p2 * cy + p3 * y);
        }
      }
    }
  }
  return out;
}

/** Whether `p` is inside of the rings, by the even-odd rule. */
export function inside(rings: readonly Point[][], { x, y }: Point): boolean {
  let is = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i] as Point;
      const b = ring[j] as Point;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) is = !is;
    }
  return is;
}
