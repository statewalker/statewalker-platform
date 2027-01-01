// MapLibre draws all areas of a layer, then all lines, then all words, and a drawing has one order
// from the bottom to the top. So objects are dealt into slots, each with a layer for areas, one for
// lines and one for words: an object goes into the slot of what it lies on where that keeps the
// order, else into the next.

import RBush from "rbush";
import { kindOf } from "./kinds.js";
import type { Box } from "./matrix.js";
import { drawnBox, opacityOf, turnsOf } from "./parts.js";
import type { Node, Scene } from "./scene.js";

/** An object that is drawn. */
export interface Placed {
  id: string;
  node: Node;
  box: Box;
  /** Its place in the order of all. */
  i: number;
  slot: number;
  /** The last turn in its slot that it is drawn in. */
  last: number;
  /** What it looks like besides what `node` says: where its groups put it, and what it follows. */
  look: string;
}

class Tree extends RBush<Placed> {
  override toBBox({ box: { x, y, w, h } }: Placed) {
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }
  override compareMinX = (a: Placed, b: Placed) => a.box.x - b.box.x;
  override compareMinY = (a: Placed, b: Placed) => a.box.y - b.box.y;
}

export interface Dealt {
  all: Map<string, Placed>;
  /** How many slots there are. */
  count: number;
  /** Those whose box meets `box`, from the bottom to the top. */
  find(box: Box): Placed[];
}

export function deal(scene: Scene): Dealt {
  const tree = new Tree();
  const all = new Map<string, Placed>();
  let count = 0;
  const search = ({ x, y, w, h }: Box) =>
    tree.search({ minX: x, minY: y, maxX: x + w, maxY: y + h });
  const visit = (parent: string | null) => {
    for (const node of scene.children(parent)) {
      if (node.hidden) continue;
      const kind = kindOf(node);
      if (kind.holds) {
        visit(node.id);
        continue;
      }
      const box = drawnBox(node, scene);
      if (!box) continue;
      const [first, last] = turnsOf(node, scene);
      let slot = 0;
      for (const under of search(box))
        slot = Math.max(slot, under.last <= first ? under.slot : under.slot + 1);
      const look = JSON.stringify([
        scene.world(node),
        opacityOf(node, scene),
        Array.from(scene.chain(scene.get(node.parent)), (n) => n.order),
        ...(kind.follows ? [kind.draw(node, scene)] : []),
      ]);
      const placed = { id: node.id, node, box, i: all.size, slot, last, look };
      all.set(node.id, placed);
      tree.insert(placed);
      count = Math.max(count, slot + 1);
    }
  };
  visit(null);
  return { all, count, find: (box) => search(box).sort((a, b) => a.i - b.i) };
}

const same = (a: Placed, b: Placed) =>
  a.node === b.node &&
  a.slot === b.slot &&
  a.look === b.look &&
  a.box.x === b.box.x &&
  a.box.y === b.box.y &&
  a.box.w === b.box.w &&
  a.box.h === b.box.h;

/** The boxes where two deals differ: where what changed was, and where it is. */
export function differing(before: Dealt, after: Dealt): Box[] {
  const boxes: Box[] = [];
  for (const [id, now] of after.all) {
    const was = before.all.get(id);
    if (!was || !same(was, now)) boxes.push(now.box, ...(was ? [was.box] : []));
  }
  for (const [id, was] of before.all) if (!after.all.has(id)) boxes.push(was.box);
  return boxes;
}
