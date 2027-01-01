// Affine transforms, in double precision: x' = a·x + c·y + e, y' = b·x + d·y + f.

export type Matrix = readonly [number, number, number, number, number, number];
export interface Point {
  x: number;
  y: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SAME: Matrix = [1, 0, 0, 1, 0, 0];

/** First `n`, then `m`. */
export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export function inverse([a, b, c, d, e, f]: Matrix): Matrix {
  const k = a * d - b * c || 1e-12;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
}

export const at = (m: Matrix, x: number, y: number): Point => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});

export const moved = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export const scaled = (x: number, y = x): Matrix => [x, 0, 0, y, 0, 0];
/** Angles are in radians. */
export const turned = (r: number): Matrix => [
  Math.cos(r),
  Math.sin(r),
  -Math.sin(r),
  Math.cos(r),
  0,
  0,
];
export const skewed = (x: number, y = 0): Matrix => [1, Math.tan(y), Math.tan(x), 1, 0, 0];
/** `m` with (x, y) staying where it is. */
export const around = (x: number, y: number, m: Matrix): Matrix =>
  times(moved(x, y), times(m, moved(-x, -y)));

export const corners = (m: Matrix, b: Box): Point[] => [
  at(m, b.x, b.y),
  at(m, b.x + b.w, b.y),
  at(m, b.x + b.w, b.y + b.h),
  at(m, b.x, b.y + b.h),
];

export function boxOf(points: readonly Point[]): Box {
  let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    if (p.x < x) x = p.x;
    if (p.y < y) y = p.y;
    if (p.x > right) right = p.x;
    if (p.y > bottom) bottom = p.y;
  }
  return { x, y, w: right - x, h: bottom - y };
}

/** The box around `boxes`, one at least. */
export const joined = (boxes: readonly Box[]): Box =>
  boxOf(
    boxes.flatMap((b) => [
      { x: b.x, y: b.y },
      { x: b.x + b.w, y: b.y + b.h },
    ]),
  );

/** Whether both share a place; those that only touch do. */
export const meet = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;

/** Whether it is a box at all: an object without an outline has none. */
export const isBox = (b: Box | undefined): b is Box =>
  !!b && Number.isFinite(b.x + b.y + b.w + b.h);
