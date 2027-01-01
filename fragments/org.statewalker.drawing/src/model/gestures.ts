// What a hand does: it moves, sizes, turns or skews what is selected, pulls an end of an arrow or a
// point of a path, or makes something new. A gesture is a
// small state, where that state puts the grabbed point, what can be reached (reach.ts), and the steps
// that a state is. The server says what can be reached and makes the steps at the end; the page makes
// the same steps, on the few objects it was handed, while the hand moves.

import type { Step } from "../api.js";
import { boundsOf, endsOf, kindOf, ownBox } from "./kinds.js";
import {
  around,
  at,
  type Box,
  inverse,
  joined,
  type Matrix,
  moved,
  type Point,
  SAME,
  scaled,
  skewed,
  times,
  turned,
} from "./matrix.js";
import { frameOf, outermost } from "./pick.js";
import { type Grip, gripAt, gripMoved, type Spot } from "./points.js";
import { type Lines, type Reach, Reaches, type State } from "./reach.js";
import type { Node, Scene, Style } from "./scene.js";

export const SIDES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
/** What is grabbed: what is selected itself, a side or corner of its frame, what turns it; an end of
 * an arrow or what bends it; a grip of a path's point (`in:0:3`); or nothing yet: something is made. */
export type Handle =
  | "body"
  | "turn"
  | "make"
  | "bow"
  | "from"
  | "to"
  | `${Grip}:${number}:${number}`
  | (typeof SIDES)[number];
/** What is made by drawing it. */
export const MAKES = ["rectangle", "ellipse", "arrow"] as const;
export interface Make {
  id: string;
  kind: (typeof MAKES)[number];
  style: Style;
  /** The group or layer it goes into. */
  parent: string | null;
}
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
  make?: Make;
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

type Find = (box: Box) => Iterable<Node>;
type By = { dx: number; dy: number };
/** Where a hand can go when it goes anywhere: the grabbed point is as far from where it was. */
const freely = ({ at, zoom }: Grab) =>
  new Reaches<By>(({ dx, dy }) => ({ x: at.x + dx, y: at.y + dy }), 0.1 / zoom);
/** Straight away from where it was: in one of `ways`. */
const straightOn = (reaches: Reaches<By>, zoom: number, ways: readonly (readonly number[])[]) =>
  reaches.closest(
    ways.map(([x = 0, y = 0]) => reaches.flat([0], ([d = 0]) => ({ dx: d * x, dy: d * y }))),
    4 / zoom,
  );

/** `free`, pulled to the sides and middles of others: `own` has the lines that are pulled. */
function snapped(
  scene: Scene,
  { seen, zoom }: Grab,
  find: Find,
  { reaches, free, own, mine }: { reaches: Reaches<By>; free: Reach; own: Box; mine: Set<string> },
): Reach {
  const others: Box[] = [];
  for (const node of find(seen)) {
    if (others.length >= OTHERS) break;
    if (mine.has(node.id) || kindOf(node).follows || scene.is("locked", node)) continue;
    const box = boundsOf(node, scene);
    if (box) others.push(box);
  }
  if (!others.length) return free;
  const lines = (from: "x" | "y", size: "w" | "h"): Lines => ({
    own: unique(linesOf(own[from], own[size])),
    at: unique(others.flatMap((o) => linesOf(o[from], o[size]))),
  });
  return reaches.snap(free, 6 / zoom, lines("x", "w"), lines("y", "h"));
}

const ALONG = [
  [1, 0],
  [0, 1],
] as const;
const DIAGONALS = [
  [1, 1],
  [1, -1],
] as const;

function moving(scene: Scene, grab: Grab, find: Find): Gesture {
  const ids = outermost(scene, grab.ids).map((n) => n.id);
  const reaches = freely(grab);
  return {
    reach({ shift, ctrl }) {
      const free = shift
        ? straightOn(reaches, grab.zoom, ALONG)
        : reaches.flat([0, 0], ([dx = 0, dy = 0]) => ({ dx, dy }));
      const boxes = ids.map((id) => boundsOf(scene.get(id) as Node, scene)).filter((b) => !!b);
      if (ctrl || !boxes.length) return free;
      const mine = new Set(ids.flatMap((id) => [id, ...Array.from(scene.under(id), (n) => n.id)]));
      return snapped(scene, grab, find, { reaches, free, own: joined(boxes), mine });
    },
    steps({ dx = 0, dy = 0 }, { alt }) {
      const by = [fine(grab, dx), fine(grab, dy)];
      return [alt ? { do: "duplicate", ids, by } : { do: "transform", ids, move: by }];
    },
    says: () => "",
  };
}

// ---- something new, and what holds on to others ------------------------------------------------

/** An end of an arrow: a place, or the object it holds on to. */
type End = { x: number; y: number } | { node: string };

/** What an arrow's end at `p` holds on to: the topmost that is there. Not one that is around its
 * other end too: an arrow in a room points at what is in the room. */
function held(scene: Scene, find: Find, grab: Grab, p: Point, other: Point, not?: string) {
  const isIn = (n: Node, q: Point) => {
    const box = ownBox(n, scene);
    const own = at(inverse(scene.world(n)), q.x, q.y);
    return (
      !!box && own.x >= box.x && own.y >= box.y && own.x <= box.x + box.w && own.y <= box.y + box.h
    );
  };
  return [...find(grab.seen)].findLast(
    (n) => canHold(scene, n) && n.id !== not && isIn(n, p) && !isIn(n, other),
  )?.id;
}
/** Whether arrows hold on to it. */
export const canHold = (scene: Scene, n: Node) => !kindOf(n).follows && !scene.is("locked", n);

/** A node that is made at the top of `parent`, where `m` puts it in the drawing. */
const madeIn = (scene: Scene, parent: string | null, m: Matrix) =>
  numbers(times(inverse(scene.world(scene.get(parent))), m));

function making(scene: Scene, grab: Grab, find: Find, make: Make): Gesture {
  const { id, kind, style, parent } = make;
  const reaches = freely(grab);
  const from = { x: fine(grab, grab.at.x), y: fine(grab, grab.at.y) };
  const size = ({ dx = 0, dy = 0 }: State, { alt }: Keys = {}) => {
    const k = alt ? 2 : 1;
    return { w: fine(grab, Math.abs(dx) * k), h: fine(grab, Math.abs(dy) * k) };
  };
  return {
    reach({ shift, ctrl }) {
      if (shift)
        return straightOn(
          reaches,
          grab.zoom,
          kind === "arrow" ? [...ALONG, ...DIAGONALS] : DIAGONALS,
        );
      const free = reaches.flat([0, 0], ([dx = 0, dy = 0]) => ({ dx, dy }));
      // an arrow holds on to what it comes to
      if (ctrl || kind === "arrow") return free;
      const own = { ...grab.at, w: 0, h: 0 };
      return snapped(scene, grab, find, { reaches, free, own, mine: new Set() });
    },
    steps(state, keys) {
      const { dx = 0, dy = 0 } = state;
      if (kind === "arrow") {
        const to = { x: fine(grab, grab.at.x + dx), y: fine(grab, grab.at.y + dy) };
        const end = (p: Point, other: Point): End => {
          const node = keys.ctrl ? undefined : held(scene, find, grab, p, other);
          return node ? { node } : { ...p };
        };
        const props = { from: end(from, to), to: end(to, from) };
        return [{ do: "create", id, kind, parent, m: madeIn(scene, parent, SAME), style, props }];
      }
      const { w, h } = size(state, keys);
      const x = keys.alt ? from.x - w / 2 : Math.min(from.x, from.x + dx);
      const y = keys.alt ? from.y - h / 2 : Math.min(from.y, from.y + dy);
      const m = madeIn(scene, parent, moved(fine(grab, x), fine(grab, y)));
      return [{ do: "create", id, kind, parent, m, style, props: { w, h } }];
    },
    says(state) {
      const { w, h } = size(state);
      return kind === "arrow" ? "" : `${Math.round(w)} × ${Math.round(h)}`;
    },
  };
}

/** An end of the arrow `one` is pulled, or what bends it. */
function pulling(scene: Scene, grab: Grab, find: Find, one: Node): Gesture | undefined {
  const { handle } = grab;
  if (handle !== "from" && handle !== "to" && handle !== "bow") return undefined;
  const m = scene.world(one);
  const place = (n: Node, of: "from" | "to" | "bow") => {
    const { x, y } = endsOf(n, scene)[of];
    return at(m, x, y);
  };
  const set = (props: Record<string, unknown>): Step[] => [{ do: "set", ids: [one.id], props }];
  if (handle === "bow") {
    const bent = (bow: number): Node => ({ ...one, props: { ...one.props, bow } });
    const reaches = new Reaches<{ bow: number }>(
      ({ bow }) => place(bent(bow), "bow"),
      0.1 / grab.zoom,
    );
    return {
      // without a bend it is straight: where the ends are is left to them
      reach: ({ shift }) =>
        shift ? reaches.only([{ bow: 0 }]) : reaches.curve(-1.5, 1.5, (bow) => ({ bow })),
      steps: ({ bow = 0 }) => set({ bow: Math.abs(bow) < 0.02 ? 0 : Number(bow.toFixed(3)) }),
      says: () => "",
    };
  }
  const was = place(one, handle);
  const reaches = freely(grab);
  const across = handle === "from" ? "to" : "from";
  const holds: string | undefined = one.props[across]?.node;
  const box = boundsOf(scene.get(holds) ?? one, scene);
  const other = holds && box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : place(one, across);
  return {
    reach: ({ shift }) =>
      shift
        ? straightOn(reaches, grab.zoom, [...ALONG, ...DIAGONALS])
        : reaches.flat([0, 0], ([dx = 0, dy = 0]) => ({ dx, dy })),
    steps({ dx = 0, dy = 0 }, { ctrl }) {
      const p = { x: was.x + dx, y: was.y + dy };
      const node = ctrl ? undefined : held(scene, find, grab, p, other, holds);
      const own = at(inverse(m), p.x, p.y);
      return set({ [handle]: node ? { node } : { x: fine(grab, own.x), y: fine(grab, own.y) } });
    },
    says: () => "",
  };
}

/** A point of a path, or one of its handles. */
function pointing(scene: Scene, grab: Grab, find: Find, one: Node): Gesture | undefined {
  const [grip, piece, point] = grab.handle.split(":") as [Grip, string, string];
  const spot: Spot = [Number(piece), Number(point)];
  const pieces = one.props.pieces ?? [];
  const own = one.kind === "path" ? gripAt(pieces, grip, spot) : undefined;
  if (!own) return undefined;
  const back = inverse(scene.world(one));
  const reaches = freely(grab);
  const place = at(scene.world(one), own.x, own.y);
  return {
    reach({ shift, ctrl }) {
      if (shift) return straightOn(reaches, grab.zoom, [...ALONG, ...DIAGONALS]);
      const free = reaches.flat([0, 0], ([dx = 0, dy = 0]) => ({ dx, dy }));
      if (ctrl || grip !== "point") return free;
      const box = { ...place, w: 0, h: 0 };
      return snapped(scene, grab, find, { reaches, free, own: box, mine: new Set([one.id]) });
    },
    steps({ dx = 0, dy = 0 }, { alt }) {
      const by = [back[0] * dx + back[2] * dy, back[1] * dx + back[3] * dy] as const;
      const now = gripMoved(pieces, grip, spot, [fine(grab, by[0]), fine(grab, by[1])], alt);
      return [{ do: "set", ids: [one.id], props: { pieces: now } }];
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
export function gestureOf(scene: Scene, grab: Grab, find: Find): Gesture | undefined {
  if (grab.make) return making(scene, grab, find, grab.make);
  const nodes = outermost(scene, grab.ids);
  const [one] = nodes;
  if (!one || nodes.some((n) => scene.is("locked", n))) return undefined;
  const { handle } = grab;
  if (handle === "body") return moving(scene, grab, find);
  if (handle === "turn") return turning(scene, grab);
  if ((SIDES as readonly string[]).includes(handle)) return sizing(scene, grab);
  if (nodes.length > 1) return undefined;
  return handle.includes(":")
    ? pointing(scene, grab, find, one)
    : one.kind === "arrow"
      ? pulling(scene, grab, find, one)
      : undefined;
}
