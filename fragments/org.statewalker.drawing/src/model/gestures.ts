// What a hand does to what is selected: it moves it, sizes it, turns it, skews it. A gesture is a
// small state, where that state puts the grabbed point, what can be reached (reach.ts), and the steps
// that a state is. The server says what can be reached and makes the steps at the end; the page makes
// the same steps, on the few objects it was handed, while the hand moves.

import type { Step } from "../api.js";
import { boundsOf, kindOf } from "./kinds.js";
import {
  around,
  at,
  type Box,
  inverse,
  joined,
  type Matrix,
  moved,
  type Point,
  scaled,
  skewed,
  times,
  turned,
} from "./matrix.js";
import { frameOf, outermost } from "./pick.js";
import { type Lines, type Reach, Reaches, type State } from "./reach.js";
import type { Node, Scene } from "./scene.js";

export const SIDES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
/** What is grabbed: what is selected itself, a side or corner of its frame, or what turns it. */
export type Handle = "body" | "turn" | (typeof SIDES)[number];
export interface Keys {
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
}
/** A hand that took hold of something. */
export interface Grab {
  ids: readonly string[];
  handle: Handle;
  at: Point;
  /** Pixels in a unit, where it is seen. */
  zoom: number;
  /** What is seen of the drawing. */
  seen: Box;
}

export interface Gesture {
  reach(keys: Keys): Reach;
  steps(state: State, keys: Keys): Step[];
  /** What the state is, in a few letters: "45°", "120 × 80". */
  says(state: State): string;
}

/** At most so many others are snapped to. */
const OTHERS = 300;
const DEGREE = Math.PI / 180;
const unique = (all: number[]) => [...new Set(all.map((v) => Number(v.toFixed(3))))];
const linesOf = (from: number, size: number) => [from, from + size / 2, from + size];

function moving(scene: Scene, grab: Grab, find: (box: Box) => Iterable<Node>): Gesture {
  const ids = outermost(scene, grab.ids).map((n) => n.id);
  const reaches = new Reaches<{ dx: number; dy: number }>(
    ({ dx, dy }) => ({ x: grab.at.x + dx, y: grab.at.y + dy }),
    0.1 / grab.zoom,
  );
  const snapped = (free: Reach): Reach => {
    const boxes = ids.map((id) => boundsOf(scene.get(id) as Node, scene)).filter((b) => !!b);
    if (!boxes.length) return free;
    const mine = new Set(ids.flatMap((id) => [id, ...Array.from(scene.under(id), (n) => n.id)]));
    const others: Box[] = [];
    for (const node of find(grab.seen)) {
      if (others.length >= OTHERS) break;
      if (mine.has(node.id) || kindOf(node).follows || scene.is("locked", node)) continue;
      const box = boundsOf(node, scene);
      if (box) others.push(box);
    }
    if (!others.length) return free;
    const own = joined(boxes);
    const lines = (from: "x" | "y", size: "w" | "h"): Lines => ({
      own: linesOf(own[from], own[size]),
      at: unique(others.flatMap((o) => linesOf(o[from], o[size]))),
    });
    return reaches.snap(free, 6 / grab.zoom, lines("x", "w"), lines("y", "h"));
  };
  return {
    reach({ shift, ctrl }) {
      const free = shift
        ? reaches.closest(
            [
              reaches.flat([0], ([dx = 0]) => ({ dx, dy: 0 })),
              reaches.flat([0], ([dy = 0]) => ({ dx: 0, dy })),
            ],
            4 / grab.zoom,
          )
        : reaches.flat([0, 0], ([dx = 0, dy = 0]) => ({ dx, dy }));
      return ctrl ? free : snapped(free);
    },
    steps({ dx = 0, dy = 0 }, { alt }) {
      const by = [fine(grab, dx), fine(grab, dy)];
      return [alt ? { do: "duplicate", ids, by } : { do: "transform", ids, move: by }];
    },
    says: () => "",
  };
}

/** To a hundredth of a pixel, so that what is kept has no more digits than were drawn. */
function fine({ zoom }: Grab, v: number): number {
  const digits = Math.max(0, Math.min(12, Math.ceil(2 + Math.log10(zoom))));
  return Number(v.toFixed(digits)) + 0;
}

/** Six numbers of a matrix, as a step says them. */
const numbers = (m: Matrix) => m.map((v) => Number(v.toPrecision(12))) as unknown as Matrix;

function turning(scene: Scene, grab: Grab): Gesture | undefined {
  const frame = frameOf(scene, grab.ids);
  if (!frame) return undefined;
  const { m, box } = frame;
  const ids = outermost(scene, grab.ids).map((n) => n.id);
  const middle = at(m, box.x + box.w / 2, box.y + box.h / 2);
  const own = Math.atan2(m[1], m[0]) / DEGREE;
  const reaches = new Reaches<{ turn: number }>(
    ({ turn }) => at(around(middle.x, middle.y, turned(turn * DEGREE)), grab.at.x, grab.at.y),
    0.1 / grab.zoom,
  );
  const short = (turn: number) => {
    const t = Number((((turn % 360) + 360) % 360).toFixed(2));
    return t > 180 ? t - 360 : t;
  };
  return {
    reach: ({ shift }) =>
      shift
        ? reaches.only(Array.from({ length: 24 }, (_, i) => ({ turn: i * 15 - own })))
        : reaches.curve(-180, 180, (turn) => ({ turn })),
    steps: ({ turn = 0 }) => [
      { do: "transform", ids, turn: short(turn), about: [middle.x, middle.y] },
    ],
    says: ({ turn = 0 }) => `${Math.round(short(own + turn))}°`,
  };
}

function sizing(scene: Scene, grab: Grab): Gesture | undefined {
  const frame = frameOf(scene, grab.ids);
  if (!frame) return undefined;
  const { m, box } = frame;
  const nodes = outermost(scene, grab.ids);
  const ids = nodes.map((n) => n.id);
  const [one] = nodes as [Node];
  const fits = nodes.length === 1 && !!kindOf(one).fit;
  const { handle } = grab;
  const across = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const down = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  const from = at(inverse(m), grab.at.x, grab.at.y);
  // what stays where it is
  const still = { x: box.x + (across < 0 ? box.w : 0), y: box.y + (down < 0 ? box.h : 0) };
  type Size = { w: number; h: number; skew: number };
  const now: Size = { w: box.w, h: box.h, skew: 0 };
  const bent = (skew: number) =>
    around(still.x, still.y, across ? skewed(0, skew * across) : skewed(skew * down, 0));
  const reaches = new Reaches<Size>(({ w, h, skew }) => {
    if (skew) return at(times(m, bent(skew)), from.x, from.y);
    return at(m, from.x + (w - box.w) * across, from.y + (h - box.h) * down);
  }, 0.1 / grab.zoom);
  const least = 1 / grab.zoom;
  const inFrame = (by: Matrix): Step[] => [
    { do: "transform", ids, matrix: numbers(times(m, times(by, inverse(m)))) },
  ];
  const skews = !(across && down);
  return {
    reach({ shift, alt }) {
      if (alt && skews) return reaches.curve(-1.4, 1.4, (skew) => ({ ...now, skew }));
      if (shift && !skews && box.w && box.h)
        return reaches.flat([1], ([k = 1]) => ({ w: box.w * k, h: box.h * k, skew: 0 }), [
          [least / Math.min(box.w, box.h), null],
        ]);
      const sides = [...(across ? ["w" as const] : []), ...(down ? ["h" as const] : [])];
      return reaches.flat(
        sides.map((side) => now[side]),
        (sizes) => ({ ...now, ...Object.fromEntries(sides.map((side, i) => [side, sizes[i]])) }),
        sides.map(() => [least, null]),
      );
    },
    steps(state) {
      const { skew = 0 } = state;
      if (skew) return inFrame(bent(skew));
      const size = (side: "w" | "h") =>
        box[side] || (side === "w" ? across : down)
          ? Math.max(1e-6, fine(grab, state[side] ?? 0))
          : 0;
      const to = { w: size("w"), h: size("h") };
      const x = across < 0 ? still.x - to.w : box.x;
      const y = down < 0 ? still.y - to.h : box.y;
      if (fits) return [{ do: "fit", id: one.id, box: { x, y, ...to } }];
      const by = scaled(box.w ? to.w / box.w : 1, box.h ? to.h / box.h : 1);
      return inFrame(times(moved(x, y), times(by, moved(-box.x, -box.y))));
    },
    says: ({ w = 0, h = 0, skew = 0 }) =>
      skew ? `${Math.round(skew / DEGREE)}°` : `${Math.round(w)} × ${Math.round(h)}`,
  };
}

/** The gesture of a hand that took hold of `grab`. `find`: the objects in a part of the drawing. */
export function gestureOf(
  scene: Scene,
  grab: Grab,
  find: (box: Box) => Iterable<Node>,
): Gesture | undefined {
  const nodes = outermost(scene, grab.ids);
  if (!nodes.length || nodes.some((n) => scene.is("locked", n))) return undefined;
  if (grab.handle === "body") return moving(scene, grab, find);
  return grab.handle === "turn" ? turning(scene, grab) : sizing(scene, grab);
}
