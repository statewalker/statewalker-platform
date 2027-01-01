// One area cut out of others.

import { area, difference, FillRule, intersect } from "clipper2-ts";
import { kindOf } from "./kinds.js";
import { at, type Box, boxOf, inverse, meet, type Point } from "./matrix.js";
import { flat, inside } from "./outline.js";
import type { Node, Scene } from "./scene.js";

/** Parts of a unit that are told apart. */
const FINE = 256;

/** The `props` of objects that stand for a place without a size, such as a point of a map. */
export const spots = new WeakSet<object>();

/** Whether it is an area that can be cut: no word, no line, and nothing that holds others. */
export function isArea(node: Node): boolean {
  if (node.drawn) return false;
  const kind = kindOf(node);
  if (kind.text || kind.open || kind.ink || kind.holds) return false;
  return node.kind !== "path" || node.props.pieces.every((p: { closed?: boolean }) => p.closed);
}

/** Its edges in the drawing. */
function edges(scene: Scene, node: Node): Point[][] {
  const m = scene.world(node);
  return flat(kindOf(node).draw(node, scene).ops, 24)
    .filter((ring) => ring.length > 2)
    .map((ring) =>
      ring.map((p) => {
        const { x, y } = at(m, p.x, p.y);
        return { x: Math.round(x * FINE), y: Math.round(y * FINE) };
      }),
    );
}

export interface Knife {
  rings: Point[][];
  box: Box;
}
/** Undefined for one that has no area. */
export function knifeOf(scene: Scene, node: Node): Knife | undefined {
  const rings = isArea(node) && !spots.has(node.props) ? edges(scene, node) : [];
  return rings.length ? { rings, box: boxOf(rings.flat()) } : undefined;
}

/** What `knife` leaves of `node`: `same` when they share no area, nothing when it is all of it. */
export function leftOf(scene: Scene, node: Node, knife: Knife): "same" | Node | undefined {
  const own = edges(scene, node);
  if (!own.length || !meet(boxOf(own.flat()), knife.box)) return "same";
  if (spots.has(node.props)) {
    const { x, y, w, h } = boxOf(own.flat());
    return inside(knife.rings, { x: x + w / 2, y: y + h / 2 }) ? undefined : "same";
  }
  const shared = intersect(own, knife.rings, FillRule.EvenOdd);
  // two that only touch share less than a part in size
  if (shared.reduce((sum, ring) => sum + area(ring), 0) < 2) return "same";
  const left = difference(own, knife.rings, FillRule.EvenOdd);
  if (!left.length) return undefined;
  const back = inverse(scene.world(node));
  const pieces = left.map((ring) => ({
    closed: true,
    points: ring.map((p) => at(back, p.x / FINE, p.y / FINE)),
  }));
  return { ...node, kind: "path", props: { pieces } };
}
