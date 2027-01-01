// What of a drawing is at a place, and what a hand takes there.

import { type Ink, wayOf } from "./ink.js";
import { boundsOf, kindOf, lookOf, ownBox } from "./kinds.js";
import { at, type Box, inverse, joined, type Matrix, type Point, SAME } from "./matrix.js";
import { flat, inside } from "./outline.js";
import type { Node, Scene } from "./scene.js";
import type { Dealt } from "./slots.js";

/** How far `p` is from the lines through `rings`. */
function away(rings: readonly Point[][], p: Point): number {
  let least = Number.POSITIVE_INFINITY;
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = [ring[i - 1] as Point, ring[i] as Point];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const long = dx * dx + dy * dy;
      const t = long ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
      least = Math.min(least, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y));
    }
  return least;
}

/** Whether `p` is on `n`, or nearer to it than `slack`. */
export function isOn(n: Node, scene: Scene, p: Point, slack: number): boolean {
  const parts = lookOf(n);
  if (parts) return parts.some((part) => isOn(part, scene, p, slack));
  const kind = kindOf(n);
  const m = scene.world(n);
  const own = at(inverse(m), p.x, p.y);
  const near = slack / (Math.hypot(m[0], m[1]) || 1);
  if (kind.text) {
    const box = ownBox(n, scene);
    return (
      !!box && own.x >= box.x && own.y >= box.y && own.x <= box.x + box.w && own.y <= box.y + box.h
    );
  }
  if (kind.ink) {
    const way = wayOf(n.props as Ink);
    // a dot has no way
    const line = way.length === 1 ? [...way, ...way] : way;
    return away([line], own) <= near + n.props.size / 2;
  }
  const rings = flat(kind.draw(n, scene).ops);
  const { fill, stroke, width = 1 } = n.style ?? {};
  if (fill && fill !== "none" && !kind.open && inside(rings, own)) return true;
  return away(rings, own) <= near + (stroke && stroke !== "none" ? width / 2 : 0);
}

/** The topmost object at `p` that a hand can take. */
export function pick(scene: Scene, dealt: Dealt, p: Point, slack: number): Node | undefined {
  return dealt
    .find({ x: p.x - slack, y: p.y - slack, w: 2 * slack, h: 2 * slack })
    .findLast(({ node }) => !scene.is("locked", node) && isOn(node, scene, p, slack))?.node;
}

/** What is taken with `n`: the outermost group it is in, under its layer or under the group
 * `inGroup` that somebody went into. */
export function taken(scene: Scene, n: Node, inGroup?: string): Node {
  let out = n;
  for (const holder of scene.chain(scene.get(n.parent))) {
    if (holder.kind === "layer" || holder.id === inGroup) break;
    out = holder;
  }
  return out;
}

const holds = (a: Box, b: Box) =>
  b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/** All that lies wholly in `box`. */
export function within(scene: Scene, dealt: Dealt, box: Box, inGroup?: string): string[] {
  const found = new Map<string, boolean>();
  for (const { node } of dealt.find(box)) {
    if (scene.is("locked", node)) continue;
    const its = taken(scene, node, inGroup);
    if (found.has(its.id)) continue;
    const bounds = boundsOf(its, scene);
    found.set(its.id, !!bounds && holds(box, bounds));
  }
  return [...found].filter(([, whole]) => whole).map(([id]) => id);
}

/** Those of `ids` that are there, without any that is in another of them. */
export function outermost(scene: Scene, ids: readonly string[]): Node[] {
  const all = new Set(ids);
  return [...all]
    .map((id) => scene.get(id))
    .filter((n) => n !== undefined)
    .filter((n) => {
      for (const holder of scene.chain(scene.get(n.parent))) if (all.has(holder.id)) return false;
      return true;
    });
}

export interface Frame {
  m: Matrix;
  box: Box;
}
/** The frame around what is selected: one object's is turned and skewed with it. */
export function frameOf(scene: Scene, ids: readonly string[]): Frame | undefined {
  const nodes = outermost(scene, ids);
  const [one] = nodes;
  if (one && nodes.length === 1) {
    const box = ownBox(one, scene);
    return box && { m: scene.world(one), box };
  }
  const boxes = nodes.map((n) => boundsOf(n, scene)).filter((b) => b !== undefined);
  return boxes.length ? { m: SAME, box: joined(boxes) } : undefined;
}
