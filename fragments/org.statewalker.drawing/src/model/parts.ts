// What of an object is drawn, as MapLibre can draw it: areas, lines and words, in the coordinates of
// the drawing. The server cuts its tiles from them; the page draws what is being dragged with the
// same code.

import { EndType, FillRule, inflatePaths, JoinType, union } from "clipper2-ts";
import simplify from "simplify-js";
import { boundsOf, kindOf, type Lines, lookOf } from "./kinds.js";
import { FAMILY, widthOf } from "./letters.js";
import { at, type Box, joined, type Matrix, type Point } from "./matrix.js";
import { flat, inside, type Op } from "./outline.js";
import type { Node, Scene } from "./scene.js";

/** What a part is drawn with: `f` an area; `l` a line; `g` an area that lies over lines; `t` a word.
 * In one slot all of `f` are drawn first, then `l`, `g` and `t`. */
export type Pass = "f" | "l" | "g" | "t";
export const PASSES: readonly Pass[] = ["f", "l", "g", "t"];
const TURN: Readonly<Record<Pass, number>> = { f: 0, l: 1, g: 2, t: 3 };

/** A colour and how much it covers. */
interface Paint {
  c: string;
  o: number;
}
export type Part =
  | { pass: "f" | "g"; areas: Point[][][]; paint: Paint }
  /** `w`: how thick it is. */
  | { pass: "l"; lines: Point[][]; paint: Paint & { w: number } }
  /** `z` its size, `r` its turn in degrees, `b` 1 for bold, `e` what goes between two letters, in
   * sizes: MapLibre knows no pairs of letters. */
  | {
      pass: "t";
      at: Point;
      paint: Paint & { t: string; z: number; r: number; b: number; e: number };
    };

export { FAMILY };

export const BLACK = "#111214";
const painted = (colour: string | undefined): colour is string => !!colour && colour !== "none";

/** Whether `m` leaves squares square, and does not mirror. */
function straight([a, b, c, d]: Matrix): boolean {
  const [n, m] = [Math.hypot(a, b), Math.hypot(c, d)];
  return Math.abs(a * c + b * d) < 1e-3 * n * m && Math.abs(n - m) < 1e-3 * n && a * d - b * c > 0;
}

const lined = ({ style }: Node) => painted(style?.stroke) && (style?.width ?? 1) > 0;
const filled = (n: Node) => painted(n.style?.fill) && !kindOf(n).open;

/** The first and the last turn that a node is drawn in, without working out its outline. */
export function turnsOf(n: Node, scene: Scene): [first: number, last: number] {
  const parts = lookOf(n);
  if (parts) {
    const turns = parts.map((part) => turnsOf(part, scene));
    return [Math.min(3, ...turns.map(([a]) => a)), Math.max(0, ...turns.map(([, b]) => b))];
  }
  if (kindOf(n).text) return [TURN.t, TURN.t];
  if (kindOf(n).ink) return [TURN.f, TURN.f];
  const line = lined(n) ? TURN[straight(scene.world(n)) ? "l" : "g"] : 0;
  return [filled(n) || kindOf(n).open ? 0 : line, line];
}

const signed = (ring: readonly Point[]) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[j] as Point, ring[i] as Point];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
};

/** Areas that don't cross themselves, each with its holes. `fine`: parts of a unit that are told
 * apart. */
export function cleaned(
  rings: readonly Point[][],
  fine: number,
  rule: FillRule = FillRule.EvenOdd,
): Point[][][] {
  const whole = rings.map((r) =>
    r.map((p) => ({ x: Math.round(p.x * fine), y: Math.round(p.y * fine) })),
  );
  const out = union(whole, [], rule).map((r) =>
    r.map((p): Point => ({ x: p.x / fine, y: p.y / fine })),
  );
  const outer = out
    .filter((r) => signed(r) > 0)
    .sort((a, b) => signed(a) - signed(b))
    .map((r) => [r]);
  // a hole is in the smallest area around it
  for (const hole of out)
    if (signed(hole) < 0) outer.find(([o]) => inside([o as Point[]], hole[0] as Point))?.push(hole);
  return outer;
}

/** So many dashes one object has at the most. */
const DASHES = 20_000;
/** `lines` as dashes: `dash` says how long one is, and the gap after it, in turn. `k`: pixels in a
 * unit. */
function dashed(lines: readonly Point[][], dash: readonly number[], k: number): Point[][] {
  // dashes of less than a pixel nobody tells apart, and too many of them would take all the memory
  const long = dash.reduce((sum, d) => sum + d, 0);
  if (!(long * k > 0.5) || dash.some((d) => !(d >= 0))) return [...lines];
  const all = lines.reduce(
    (sum, line) =>
      line.reduce((sum, p, i) => {
        const before = line[i - 1] ?? p;
        return sum + Math.hypot(p.x - before.x, p.y - before.y);
      }, sum),
    0,
  );
  if (!((all / long) * dash.length < DASHES)) return [...lines];
  const out: Point[][] = [];
  for (const line of lines) {
    let [on, i] = [true, 0];
    let left = dash[0] as number;
    let now: Point[] = line.slice(0, 1);
    for (let j = 1; j < line.length; j++) {
      let a = line[j - 1] as Point;
      const b = line[j] as Point;
      for (;;) {
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        if (far <= left) {
          if (on) now.push(b);
          left -= far;
          break;
        }
        a = { x: a.x + ((b.x - a.x) * left) / far, y: a.y + ((b.y - a.y) * left) / far };
        if (on) {
          now.push(a);
          out.push(now);
        }
        on = !on;
        now = [a];
        left = dash[++i % dash.length] as number;
      }
    }
    if (on && now.length > 1) out.push(now);
  }
  return out;
}

/** Each word of a text in its place. */
function* wordsOf({ lines, size, weight, height, align, width }: Lines) {
  for (const [i, line] of lines.entries()) {
    const spare = width - widthOf(line.trimEnd(), size, weight);
    const from = align === "center" ? spare / 2 : align === "right" ? spare : 0;
    for (const { 0: word, index } of line.matchAll(/\S+/g)) {
      const long = widthOf(word, size, weight);
      const letters = [...word];
      const apart = letters.reduce((sum, letter) => sum + widthOf(letter, size, weight), 0);
      yield {
        word,
        x: from + widthOf(line.slice(0, index), size, weight) + long / 2,
        y: (i + 0.5) * height,
        spacing: (long - apart) / letters.length / size,
      };
    }
  }
}

/** How much of `n` is seen through what it is in. */
export function opacityOf(n: Node, scene: Scene): number {
  let o = 1;
  for (const of of scene.chain(n)) o *= of.style?.opacity ?? 1;
  return o;
}

/** The parts of `n` for a screen where a unit is `k` pixels. */
export function partsOf(n: Node, scene: Scene, k: number): Part[] {
  const its = lookOf(n);
  if (its) return its.flatMap((part) => partsOf(part, scene, k));
  const kind = kindOf(n);
  const m = scene.world(n);
  const o = opacityOf(n, scene);
  const style = n.style ?? {};
  const grow = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const text = kind.text?.(n);
  if (text) {
    const r = +((Math.atan2(m[1], m[0]) * 180) / Math.PI).toFixed(3);
    return Array.from(wordsOf(text), ({ word, x, y, spacing }) => ({
      pass: "t",
      at: at(m, x, y),
      paint: {
        c: style.fill ?? BLACK,
        o,
        t: word,
        z: text.size * grow,
        r,
        b: text.weight === 600 ? 1 : 0,
        e: +spacing.toFixed(4),
      },
    }));
  }

  const out: Part[] = [];
  const { ops, head } = kind.draw(n, scene);
  const steps = Math.round(9 * Math.sqrt(grow * k * (ops.length > 40 ? 1 : 4)));
  const rings = flat(ops, Math.max(6, Math.min(96, steps)));
  /** What is left away is a tenth of a pixel. */
  const world = (ring: readonly Point[]) =>
    simplify(
      ring.map((p) => at(m, p.x, p.y)),
      0.1 / k,
      true,
    ) as Point[];
  const fine = 64 * Math.max(1, Math.min(32, k));
  if (kind.ink) {
    const areas = cleaned(rings.map(world), fine, FillRule.NonZero);
    return [{ pass: "f", areas, paint: { c: style.stroke ?? BLACK, o } }];
  }
  if (filled(n)) {
    const closed = rings.filter((r) => r.length > 2).map(world);
    const areas = kind.simple
      ? closed.map((r) => [signed(r) < 0 ? r.reverse() : r])
      : cleaned(closed, fine);
    out.push({ pass: "f", areas, paint: { c: style.fill as string, o } });
  }
  const c = style.stroke ?? BLACK;
  if (head) {
    const ring = world(flat(head as Op[])[0] ?? []);
    out.push({ pass: "f", areas: [[signed(ring) < 0 ? ring.reverse() : ring]], paint: { c, o } });
  }
  if (!lined(n)) return out;
  const width = style.width ?? 1;
  const open = rings.filter((r) => r.length > 1);
  const lines = style.dash?.length ? dashed(open, style.dash, grow * k) : open;
  if (straight(m)) {
    out.push({ pass: "l", lines: lines.map(world), paint: { c, o, w: width * grow } });
    return out;
  }
  // a line on something skewed is thicker one way than the other: its outline is skewed with it
  const F = 256;
  const fat = union(
    inflatePaths(
      lines.map((r) => r.map((p) => ({ x: Math.round(p.x * F), y: Math.round(p.y * F) }))),
      (width * F) / 2,
      JoinType.Round,
      EndType.Round,
      2,
      F * 0.02,
    ),
    [],
    FillRule.NonZero,
  ).map((r) => world(r.map((p) => ({ x: p.x / F, y: p.y / F }))));
  out.push({ pass: "g", areas: cleaned(fat, fine), paint: { c, o } });
  return out;
}

/** The box of all that is drawn of `n`: its line and its head too. */
export function drawnBox(n: Node, scene: Scene): Box | undefined {
  const parts = lookOf(n);
  if (parts) {
    const boxes = parts.map((part) => drawnBox(part, scene)).filter((b) => b !== undefined);
    return boxes.length ? joined(boxes) : undefined;
  }
  const m = scene.world(n);
  const box = boundsOf(n, scene, m);
  if (!box) return undefined;
  const kind = kindOf(n);
  const line = lined(n) && !kind.ink ? (n.style?.width ?? 1) / 2 : 0;
  // letters reach over their own box a little; an arrow's head stands beside its line
  const more = kind.text ? 4 : kind.open ? 6 + line * 4 : 0;
  const by = (line + more) * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) + 0.5;
  return { x: box.x - by, y: box.y - by, w: box.w + 2 * by, h: box.h + 2 * by };
}
