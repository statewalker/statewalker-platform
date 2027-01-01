// What a page asks while a hand works on a drawing: what is there, what can be reached from it, and
// at the end the change. All of it is worked out here, on the whole drawing; the page is handed the
// objects that move and the places they can go (src/model/gestures.ts), and draws them meanwhile.

import { validate } from "@statewalker/core.sdk/schema";
import { type Step, StepSchema, StyleSchema } from "./api.js";
import {
  canHold,
  type Gesture,
  type Grab,
  gestureOf,
  type Handle,
  type Keys,
  MAKES,
  type Make,
} from "./model/gestures.js";
import { boundsOf, endsOf, kindOf } from "./model/kinds.js";
import { at, type Box, boxOf, inverse, type Matrix, type Point, times } from "./model/matrix.js";
import { type Frame, frameOf, isOn, outermost, pick, taken } from "./model/pick.js";
import { follow, type Reach } from "./model/reach.js";
import { type Node, newId, type Scene, type Style } from "./model/scene.js";
import type { Dealt } from "./model/slots.js";

/** A hand comes down on the drawing. */
export interface Press extends Omit<Grab, "handle" | "make"> {
  /** What of the frame around the selection it is on, if any. */
  handle?: Exclude<Handle, "body">;
  /** Something is made instead. */
  make?: Pick<Make, "kind" | "style">;
  /** The group gone into. */
  inGroup?: string;
  keys: Keys;
}
/** What the page moves until the hand lets go. */
export interface Lifted {
  grab: Grab;
  keys: Keys;
  /** Those that are drawn by the page meanwhile, and the slot that each is in. */
  moving: { id: string; slot: number }[];
  /** They, and all that says where they are and how they look. */
  nodes: readonly Node[] | { address: string };
  /** Those among them that an arrow's end can hold on to, from the bottom to the top. */
  holds?: string[];
  reach: Reach;
}
export interface Taken {
  /** What is selected now. */
  ids: string[];
  lifted?: Lifted & { nodes: readonly Node[] };
  /** The one of several selected that alone is, when the hand lets go without having moved. */
  only?: string;
  /** What was taken is not in the group gone into: it is out of it. */
  out?: true;
}
/** The hand lets go at `at`. */
export interface Drop {
  grab: Grab;
  keys: Keys;
  at: Point;
  /** The choice it was in last (`Found.way`). */
  way?: string;
}

/** An arrow's end finds no more than these to hold on to. */
const HOLDS = 300;
/** The ends of arrows, and what makes one, hold on to others. */
const holding = ({ handle, make }: Grab) =>
  make ? make.kind === "arrow" : handle === "from" || handle === "to";

export const finder = (dealt: Dealt) => (box: Box) => dealt.find(box).map((p) => p.node);

/** What `ids` is made of, and what goes with it: arrows that follow it. */
function lift(scene: Scene, dealt: Dealt, grab: Grab, keys: Keys): Taken["lifted"] {
  const reach = gestureOf(scene, grab, finder(dealt))?.reach(keys);
  if (!reach) return undefined;
  const nodes = new Map<string, Node>();
  const moving = new Set<string>();
  const carried = new Set<string>();
  /** It and what it is in. */
  const hang = (node: Node | undefined) => {
    for (const n of scene.chain(node)) nodes.set(n.id, n);
  };
  for (const node of outermost(scene, grab.ids)) {
    hang(node);
    for (const n of [node, ...scene.under(node.id)]) {
      nodes.set(n.id, n);
      carried.add(n.id);
      if (dealt.all.has(n.id)) moving.add(n.id);
    }
  }
  for (const { node } of dealt.all.values()) {
    const followed = kindOf(node).follows?.(node) ?? [];
    if (!followed.length || !(moving.has(node.id) || followed.some((id) => carried.has(id))))
      continue;
    hang(node);
    moving.add(node.id);
    for (const id of followed) {
      hang(scene.get(id));
      for (const n of scene.under(id)) nodes.set(n.id, n);
    }
  }
  hang(scene.get(grab.make?.parent));
  const holds = holding(grab)
    ? finder(dealt)(grab.seen)
        .filter((n) => canHold(scene, n))
        .slice(-HOLDS)
    : [];
  for (const node of holds) hang(node);
  return {
    grab,
    keys,
    ...(holds.length && { holds: holds.map((n) => n.id) }),
    moving: Array.from(moving, (id) => ({ id, slot: dealt.all.get(id)?.slot ?? 0 })),
    nodes: [...nodes.values()],
    reach,
  };
}

/** What something new goes into: the group gone into, or the layer selected. */
export function holderFor(scene: Scene, ids: readonly string[], inGroup?: string): string | null {
  const [one] = ids.map((id) => scene.get(id));
  const holder =
    scene.get(inGroup) ?? (ids.length === 1 && one?.kind === "layer" ? one : undefined);
  return holder && kindOf(holder).holds && !scene.is("locked", holder) ? holder.id : null;
}

/** A step that makes `what`, which the page drew itself, in the coordinates of the drawing. */
export interface Made {
  kind: string;
  style?: Style;
  props: object;
  /** Its place in the drawing. */
  m: Matrix;
  /** What is selected, and the group gone into. */
  ids: readonly string[];
  inGroup?: string;
}
export function madeBy(scene: Scene, { ids, inGroup, ...what }: Made): Step | undefined {
  const parent = holderFor(scene, ids, inGroup);
  const m = times(inverse(scene.world(scene.get(parent))), what.m);
  const { kind, style, props } = what;
  const step = { do: "create", kind, parent, m, ...(style && { style }), props };
  return validate(StepSchema, step).length ? undefined : (step as Step);
}

export function press(
  scene: Scene,
  dealt: Dealt,
  { keys, inGroup, handle, make, ...on }: Press,
): Taken {
  const ids = on.ids.filter((id) => scene.get(id));
  if (make) {
    const { kind, style } = make;
    if (!MAKES.includes(kind) || validate(StyleSchema, style).length) return { ids };
    const its = { id: newId(), kind, style, parent: holderFor(scene, ids, inGroup) };
    const grab: Grab = {
      ids: [],
      handle: "make",
      at: on.at,
      zoom: on.zoom,
      seen: on.seen,
      make: its,
    };
    const lifted = lift(scene, dealt, grab, keys);
    return { ids, ...(lifted && { lifted }) };
  }
  const lifted = (its: string[]) => {
    const grab = { ids: its, handle: handle ?? "body", at: on.at, zoom: on.zoom, seen: on.seen };
    const up = lift(scene, dealt, grab as Grab, keys);
    return up && { lifted: up };
  };
  if (handle) return { ids, ...lifted(ids) };
  const hit = pick(scene, dealt, on.at, 4 / on.zoom);
  if (!hit) return { ids: keys.shift ? ids : [], out: true };
  const inside = Array.from(scene.chain(scene.get(hit.parent))).some((n) => n.id === inGroup);
  const out = inGroup !== undefined && !inside && { out: true as const };
  const { id } = taken(scene, hit, inGroup);
  const had = ids.includes(id);
  if (had && keys.shift) return { ids: ids.filter((i) => i !== id), ...out };
  const now = had ? ids : keys.shift ? [...ids, id] : [id];
  return { ids: now, ...out, ...lifted(now), ...(had && now.length > 1 && { only: id }) };
}

/** What can be reached with other keys held. */
export const reachOf = (scene: Scene, dealt: Dealt, grab: Grab, keys: Keys): Reach | undefined =>
  gestureOf(scene, grab, finder(dealt))?.reach(keys);

/** The steps that a hand made when it let go. */
export function dropped(scene: Scene, dealt: Dealt, { grab, keys, at, way }: Drop): Step[] {
  const gesture: Gesture | undefined = gestureOf(scene, grab, finder(dealt));
  return gesture?.steps(follow(gesture.reach(keys), at, way).state, keys) ?? [];
}

/** The ink that an eraser comes over on its way through `way`, `by` from its middle to its edge. */
export function rubbed(scene: Scene, dealt: Dealt, way: readonly Point[], by: number): string[] {
  const ids = new Set<string>();
  if (!(by > 0)) return [];
  for (const [i, to] of way.entries()) {
    const from = way[i - 1] ?? to;
    const far = Math.hypot(to.x - from.x, to.y - from.y);
    const box = boxOf([from, to]);
    const near = { x: box.x - by, y: box.y - by, w: box.w + 2 * by, h: box.h + 2 * by };
    const ink = finder(dealt)(near).filter(
      (n) => kindOf(n).ink && !ids.has(n.id) && !scene.is("locked", n),
    );
    if (!ink.length) continue;
    const steps = Math.min(1000, Math.ceil(far / by));
    for (let j = 0; j <= steps; j++) {
      const t = steps ? j / steps : 0;
      const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      for (const n of ink) if (!ids.has(n.id) && isOn(n, scene, p, by)) ids.add(n.id);
    }
  }
  return [...ids];
}

/** What is selected, as the page's frame and its properties need it. */
export interface Selected {
  ids: string[];
  frame?: Frame;
  /** Its place in the drawing. */
  box?: Box;
  /** What all of them have: what differs is left out. */
  style: Style;
  locked: boolean;
  /** When it is one alone. */
  one?: { kind: string; name?: string; props?: Record<string, unknown>; holds: boolean };
  /** An arrow's ends and the middle of its way, in the drawing. */
  ends?: Ends;
}
export type Ends = Record<"from" | "to" | "bow", Point>;
/** The props of one that are longer are not sent along: the points of such a path, and the words of
 * such a text, can't be changed in the page. */
const LONG = 60_000;

/** The ends of an arrow, when it is what is selected. */
export function arrowEnds(scene: Scene, ids: readonly string[]): Ends | undefined {
  const [one] = ids.map((id) => scene.get(id));
  if (ids.length !== 1 || one?.kind !== "arrow") return undefined;
  const m = scene.world(one);
  const { from, to, bow } = endsOf(one, scene);
  return { from: at(m, from.x, from.y), to: at(m, to.x, to.y), bow: at(m, bow.x, bow.y) };
}

export function selectedOf(scene: Scene, ids: readonly string[]): Selected {
  const nodes = outermost(scene, ids);
  const frame = frameOf(scene, ids);
  const boxes = nodes.length === 1 && nodes[0] ? boundsOf(nodes[0], scene) : frame?.box;
  const style: Record<string, unknown> = {};
  for (const key of ["fill", "stroke", "width", "opacity"] as const) {
    const all = new Set(nodes.map((n) => n.style?.[key]));
    const [value] = all;
    if (all.size === 1 && value !== undefined) style[key] = value;
  }
  const [one] = nodes;
  const ends = arrowEnds(
    scene,
    nodes.map((n) => n.id),
  );
  return {
    ...(ends && { ends }),
    ids: nodes.map((n) => n.id),
    ...(frame && { frame }),
    ...(boxes && { box: boxes }),
    style: style as Style,
    locked: nodes.some((n) => scene.is("locked", n)),
    ...(one &&
      nodes.length === 1 && {
        one: {
          kind: one.kind,
          ...(one.name && { name: one.name }),
          ...(JSON.stringify(one.props).length <= LONG && { props: one.props }),
          holds: !!kindOf(one).holds,
        },
      }),
  };
}

/** An object as the list of layers names it, those above others first. */
export interface Part {
  id: string;
  kind: string;
  /** Its name, or a text's first words. */
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  parts?: Part[];
}
/** The most that the list has. */
const PARTS = 1000;

export function partsIn(scene: Scene): { parts: Part[]; more: boolean } {
  let left = PARTS;
  const those = (parent: string | null): Part[] => {
    const out: Part[] = [];
    for (const n of [...scene.children(parent)].reverse()) {
      if (left-- <= 0) break;
      const name = n.name ?? (kindOf(n).text && String(n.props.text ?? "").slice(0, 60));
      const parts = kindOf(n).holds ? those(n.id) : [];
      out.push({
        id: n.id,
        kind: n.kind,
        ...(name && { name }),
        ...(n.hidden && { hidden: true }),
        ...(n.locked && { locked: true }),
        ...(parts.length && { parts }),
      });
    }
    return out;
  };
  const parts = those(null);
  return { parts, more: left < 0 };
}

/** What a page shows of a drawing beside its tiles. */
export interface Look {
  rev: number;
  selected: Selected;
  /** The layers and what is in them. */
  list?: ReturnType<typeof partsIn>;
}
