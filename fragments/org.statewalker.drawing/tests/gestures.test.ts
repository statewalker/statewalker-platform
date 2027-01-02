// A hand on a drawing, without a page: where a grabbed point can go, said as data, and the steps
// that the state nearest to the pointer is.

import { expect, test } from "vitest";
import { runStep } from "../src/model/edits.js";
import { type Grab, gestureOf, type Keys } from "../src/model/gestures.js";
import { boundsOf } from "../src/model/kinds.js";
import type { Point } from "../src/model/matrix.js";
import { frameOf, pick, taken, within } from "../src/model/pick.js";
import { follow } from "../src/model/reach.js";
import { type Node, Scene } from "../src/model/scene.js";
import { deal } from "../src/model/slots.js";

const SEEN = { x: -1000, y: -1000, w: 3000, h: 3000 };
const node = (id: string, x: number, y: number, more: Partial<Node> = {}): Node => ({
  id,
  kind: "rectangle",
  parent: null,
  order: `a${id}`,
  m: [1, 0, 0, 1, x, y],
  style: { fill: "#ff4f00" },
  props: { w: 100, h: 60 },
  ...more,
});
/** What is left after the hand took hold at `at` and let go at `to`. */
function dragged(nodes: Node[], grab: Partial<Grab> & { at: Point }, to: Point, keys: Keys = {}) {
  const scene = new Scene(nodes);
  const gesture = gestureOf(
    scene,
    { ids: ["1"], handle: "body", zoom: 1, seen: SEEN, ...grab },
    () => scene.nodes.values(),
  );
  if (!gesture) return undefined;
  // as it travels to the page
  const { state, lines } = follow(JSON.parse(JSON.stringify(gesture.reach(keys))), to);
  for (const step of gesture.steps(state, keys)) runStep(scene, step);
  const all = [...scene.nodes.values()];
  return { scene, lines, says: gesture.says(state), boxes: all.map((n) => boundsOf(n, scene)) };
}

test("what is moved goes with the pointer; with Shift one way only, with Alt a copy goes", () => {
  const from = { at: { x: 10, y: 10 } };
  expect(dragged([node("1", 0, 0)], from, { x: 47, y: 31 })?.boxes).toEqual([
    { x: 37, y: 21, w: 100, h: 60 },
  ]);
  expect(
    dragged([node("1", 0, 0)], from, { x: 47, y: 31 }, { shift: true })?.boxes[0],
  ).toMatchObject({ x: 37, y: 0 });
  const copied = dragged([node("1", 0, 0)], from, { x: 47, y: 31 }, { alt: true });
  expect(copied?.boxes.map((b) => [b?.x, b?.y])).toEqual([
    [0, 0],
    [37, 21],
  ]);
});

test("it snaps to the sides and the middle of others, unless Ctrl is held", () => {
  const two = [node("1", 0, 0), node("2", 300, 200)];
  const near = { x: 306, y: 9 };
  const snapped = dragged(two, { at: { x: 10, y: 10 } }, near);
  expect(snapped?.boxes[0]).toMatchObject({ x: 300, y: -1 });
  expect(snapped?.lines).toEqual([{ x: 300 }]);
  expect(dragged(two, { at: { x: 10, y: 10 } }, near, { ctrl: true })?.boxes[0]).toMatchObject({
    x: 296,
  });
});

test("a corner sizes, and the one across stays; never turned over", () => {
  const size = (handle: Grab["handle"], at: Point, to: Point, keys?: Keys) =>
    dragged([node("1", 0, 0)], { handle, at }, to, keys)?.boxes[0];
  expect(size("se", { x: 100, y: 60 }, { x: 150, y: 80 })).toEqual({ x: 0, y: 0, w: 150, h: 80 });
  expect(size("nw", { x: 0, y: 0 }, { x: 20, y: 10 })).toEqual({ x: 20, y: 10, w: 80, h: 50 });
  expect(size("e", { x: 100, y: 30 }, { x: 130, y: 300 })).toMatchObject({ w: 130, h: 60 });
  expect(size("se", { x: 100, y: 60 }, { x: -50, y: 90 })).toMatchObject({ x: 0, w: 1, h: 90 });
  const even = size("se", { x: 100, y: 60 }, { x: 200, y: 120 }, { shift: true });
  expect(even).toMatchObject({ w: 200, h: 120 });
});

test("one that is turned is sized along its own sides", () => {
  // a quarter turn: its right side is below
  const turned = node("1", 0, 0, { m: [0, 1, -1, 0, 0, 0] });
  const its = dragged([turned], { handle: "e", at: { x: -30, y: 100 } }, { x: -30, y: 150 });
  expect(its?.scene.get("1")?.props).toMatchObject({ w: 150, h: 60 });
  expect(its?.says).toBe("150 × 60");
});

test("the handle above turns, with Shift to steps of 15 degrees; a side skews with Alt", () => {
  const over = { handle: "turn" as const, at: { x: 50, y: -20 } };
  const quarter = dragged([node("1", 0, 0)], over, { x: 100, y: 30 });
  expect(quarter?.says).toBe("90°");
  expect(quarter?.boxes[0]?.w).toBeCloseTo(60, 1);
  const near = dragged([node("1", 0, 0)], over, { x: 98, y: 20 }, { shift: true });
  expect(near?.says).toBe("75°");
  const bent = dragged(
    [node("1", 0, 0)],
    { handle: "e", at: { x: 100, y: 30 } },
    { x: 100, y: 130 },
    { alt: true },
  );
  expect(bent?.says).toBe("45°");
  expect(bent?.boxes[0]?.h).toBeCloseTo(160, 0);
});

test("several go together, and none that is locked", () => {
  const two = [node("1", 0, 0), node("2", 100, 60)];
  const both = { ids: ["1", "2"], handle: "se" as const, at: { x: 200, y: 120 } };
  expect(dragged(two, both, { x: 400, y: 240 })?.boxes).toEqual([
    { x: 0, y: 0, w: 200, h: 120 },
    { x: 200, y: 120, w: 200, h: 120 },
  ]);
  const locked = [node("1", 0, 0, { locked: true })];
  expect(dragged(locked, { at: { x: 1, y: 1 } }, { x: 9, y: 9 })).toBeUndefined();
});

test("a hand takes the topmost, with the group it is in, or from a group gone into", () => {
  const scene = new Scene([
    node("1", 0, 0),
    node("g", 0, 0, { kind: "group", props: {} }),
    node("2", 50, 0, { parent: "g" }),
    node("3", 400, 0, { parent: "g", style: { stroke: "#000", width: 2 } }),
    node("4", 50, 0, { locked: true, order: "b" }),
  ]);
  const dealt = deal(scene);
  const at = (x: number, y: number) => pick(scene, dealt, { x, y }, 4)?.id;
  expect([at(10, 10), at(70, 10), at(450, 30), at(403, 30), at(900, 900)]).toEqual([
    "1",
    "2",
    undefined,
    "3",
    undefined,
  ]);
  const two = scene.get("2") as Node;
  expect([taken(scene, two).id, taken(scene, two, "g").id]).toEqual(["g", "2"]);
  expect(within(scene, dealt, { x: -5, y: -5, w: 200, h: 100 })).toEqual(["1"]);
  expect(within(scene, dealt, { x: -5, y: -5, w: 600, h: 100 })).toEqual(["1", "g"]);
  expect(frameOf(scene, ["g", "2"])?.box).toEqual({ x: 50, y: 0, w: 450, h: 60 });
});
