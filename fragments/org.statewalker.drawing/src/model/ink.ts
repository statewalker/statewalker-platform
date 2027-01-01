// Ink: what a pen wrote. Its points are packed in one short text, each as the way from the one
// before in whole parts of a unit, written as the numbers of a source map are (base64, the lowest
// five bits first, and a sixth that says that more follow).

import getStroke from "perfect-freehand";
import type { Point } from "./matrix.js";
import type { Op } from "./outline.js";

/** A place of the pen; `p`: how hard it pressed, from 0 to 1, where the device knows. */
export interface Touch extends Point {
  p?: number;
}
export type Ink = {
  /** How thick it is. */
  size: number;
  points: string;
  /** Of a unit, in the numbers of `points`; 10. */
  parts?: number;
  /** How hard the pen pressed at each point, in hundredths, packed in the same way. */
  force?: string;
  /** As thick everywhere: a highlighter. */
  even?: boolean;
};

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VALUES = new Map([...DIGITS].map((digit, i) => [digit, i]));

function packed(numbers: Iterable<number>): string {
  let out = "";
  for (const n of numbers) {
    // not with bits: they end at 32 of them
    let left = Math.abs(n) * 2 + (n < 0 ? 1 : 0);
    do {
      const five = left % 32;
      left = (left - five) / 32;
      out += DIGITS[five + (left ? 32 : 0)];
    } while (left);
  }
  return out;
}
/** What is no number ends it. */
function unpacked(text: string): number[] {
  const out: number[] = [];
  let [sum, unit] = [0, 1];
  for (const digit of text) {
    const value = VALUES.get(digit);
    if (value === undefined) break;
    sum += (value % 32) * unit;
    unit *= 32;
    if (value >= 32) continue;
    out.push(sum % 2 ? -(sum - 1) / 2 : sum / 2);
    [sum, unit] = [0, 1];
  }
  return out;
}

/** The way of the pen as what the file holds; its places are counted from the first. `fine`: how
 * many parts of a unit are told apart. */
export function inkOf(
  way: readonly Touch[],
  size: number,
  { fine = 10, even }: { fine?: number; even?: boolean } = {},
): Ink {
  const first = way[0] ?? { x: 0, y: 0 };
  const steps: number[] = [];
  const forces: number[] = [];
  let [x, y, f] = [0, 0, 0];
  for (const touch of way) {
    const now = [
      Math.round((touch.x - first.x) * fine),
      Math.round((touch.y - first.y) * fine),
    ] as const;
    const force = Math.round((touch.p ?? 0.5) * 100);
    steps.push(now[0] - x, now[1] - y);
    forces.push(force - f);
    [x, y, f] = [...now, force];
  }
  return {
    size,
    points: packed(steps),
    ...(fine !== 10 && { parts: fine }),
    ...(!even && way.some(({ p }) => p !== undefined) && { force: packed(forces) }),
    ...(even && { even }),
  };
}

export function wayOf({ points, parts = 10, force }: Ink): Touch[] {
  const steps = unpacked(points);
  const forces = force === undefined ? undefined : unpacked(force);
  const out: Touch[] = [];
  let [x, y, f] = [0, 0, 0];
  for (let i = 0; i + 1 < steps.length; i += 2) {
    x += steps[i] as number;
    y += steps[i + 1] as number;
    f += forces?.[i / 2] ?? 0;
    out.push({ x: x / parts, y: y / parts, ...(forces && { p: f / 100 }) });
  }
  return out;
}

/** Around the ink: one ring, which crosses itself where the ink does. */
export function inkPath(ink: Ink): Op[] {
  const way = wayOf(ink);
  const ring = getStroke(
    way.map(({ x, y, p = 0.5 }) => [x, y, p]),
    {
      size: ink.size,
      thinning: ink.even ? 0 : 0.6,
      smoothing: 0.5,
      streamline: 0.35,
      // without a force, a fast hand writes thinner
      simulatePressure: !ink.even && ink.force === undefined,
      last: true,
    },
  ) as [number, number][];
  const [first] = ring;
  if (!first || ring.length < 3) return [];
  const between = (a: readonly [number, number], b: readonly [number, number]) =>
    [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  // round from the middle of one side to that of the next: no corner is seen from near
  const out: Op[] = [["M", ...between(ring.at(-1) as [number, number], first)]];
  for (const [i, corner] of ring.entries())
    out.push(["Q", ...corner, ...between(corner, ring[(i + 1) % ring.length] as [number, number])]);
  out.push(["Z"]);
  return out;
}
