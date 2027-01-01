// Ink: how its points are packed, how it is filled where it crosses itself, and what an eraser takes.

import { expect, test } from "vitest";
import type { Step } from "../src/api.js";
import { rubbed } from "../src/hand.js";
import { runStep } from "../src/model/edits.js";
import { inkOf, type Touch, wayOf } from "../src/model/ink.js";
import { boundsOf } from "../src/model/kinds.js";
import type { Point } from "../src/model/matrix.js";
import { inside } from "../src/model/outline.js";
import { partsOf } from "../src/model/parts.js";
import { isOn } from "../src/model/pick.js";
import { type Node, Scene } from "../src/model/scene.js";
import { deal } from "../src/model/slots.js";
import { svgOf } from "../src/model/svg.js";

/** A knot: a loop that the pen comes back through, several times. */
const KNOT: Touch[] = Array.from({ length: 160 }, (_, i) => {
  const t = (i / 159) * Math.PI * 4;
  return { x: 100 * Math.sin(t * 1.5), y: 100 * Math.cos(t) };
});
const ink = (id: string, way: readonly Touch[], size = 8, more: object = {}): Step => ({
  do: "create",
  id,
  kind: "ink",
  x: way[0]?.x ?? 0,
  y: way[0]?.y ?? 0,
  style: { stroke: "#111214" },
  props: { ...inkOf(way, size), ...more },
});
const sceneOf = (...steps: Step[]) => {
  const scene = new Scene();
  for (const step of steps) runStep(scene, step);
  return scene;
};

test("its points are packed to about three letters each, and are the same again", () => {
  const way = KNOT.map(({ x, y }, i) => ({ x, y, p: 0.5 + 0.4 * Math.sin(i / 9) }));
  const packed = inkOf(way, 4);
  expect(packed.points).toMatch(/^[A-Za-z0-9+/]+$/);
  expect(packed.points.length).toBeLessThan(way.length * 5);
  const first = way[0] as Touch;
  for (const [i, touch] of wayOf(packed).entries()) {
    const was = way[i] as Required<Touch>;
    expect(Math.abs(touch.x + first.x - was.x)).toBeLessThan(0.051);
    expect(Math.abs(touch.y + first.y - was.y)).toBeLessThan(0.051);
    expect(Math.abs((touch.p ?? 0) - was.p)).toBeLessThan(0.0051);
  }
  const far = [
    { x: 0, y: 0 },
    { x: -3e9, y: 4e9 },
  ];
  expect(wayOf(inkOf(far, 1))).toEqual(far);
  // a text that is none of ours says what it can
  expect(wayOf({ size: 1, points: "AAg" })).toEqual([{ x: 0, y: 0 }]);
});

test("where it crosses itself it is filled, and its loops are open, from far and from near", () => {
  const scene = sceneOf(ink("k", KNOT));
  const node = scene.get("k") as Node;
  const covers = (k: number, p: Point) => {
    const [part] = partsOf(node, scene, k);
    if (part?.pass !== "f") throw new Error("no area");
    return part.areas.filter((rings) => inside(rings, p)).length;
  };
  for (const k of [0.5, 1, 16, 256]) {
    // on the line all along, where it crosses itself as well: once, not twice
    for (const p of KNOT.slice(8, -8)) expect([k, covers(k, p)]).toEqual([k, 1]);
    for (const p of [
      { x: 50, y: 0 },
      { x: -50, y: 0 },
    ])
      expect([k, covers(k, p)]).toEqual([k, 0]);
  }
  // from far it is as large, to what is seen of it
  const area = (k: number) =>
    partsOf(node, scene, k)
      .flatMap((p) => ("areas" in p ? p.areas.flat() : []))
      .reduce((sum, ring) => {
        for (const [i, a] of ring.entries()) {
          const b = ring[(i + 1) % ring.length] as Point;
          sum += (a.x * b.y - b.x * a.y) / 2;
        }
        return sum;
      }, 0);
  expect(area(0.05) / area(16)).toBeCloseTo(1, 0.7);
  expect(area(0.5) / area(16)).toBeCloseTo(1, 1.5);
  // from near it has more corners
  const corners = (k: number) =>
    partsOf(node, scene, k).flatMap((p) => ("areas" in p ? p.areas.flat(2) : [])).length;
  expect(corners(16)).toBeGreaterThan(corners(1));
});

test("a dot is seen, taken and rubbed out", () => {
  const scene = sceneOf(ink("dot", [{ x: 10, y: 10 }], 6));
  const dot = scene.get("dot") as Node;
  const box = boundsOf(dot, scene);
  expect(box?.w).toBeGreaterThan(3);
  expect(isOn(dot, scene, { x: 11, y: 11 }, 1)).toBe(true);
  expect(rubbed(scene, deal(scene), [{ x: 12, y: 12 }], 3)).toEqual(["dot"]);
});

test("the eraser takes what its way comes over, and nothing that is locked", () => {
  const line = (x: number): Touch[] => [
    { x, y: 0 },
    { x, y: 50 },
  ];
  const scene = sceneOf(
    ink("a", line(0)),
    ink("b", line(100)),
    ink("c", line(200)),
    { do: "create", id: "r", kind: "rectangle", props: { w: 300, h: 50 }, style: { fill: "red" } },
    { do: "set", ids: ["b"], locked: true },
  );
  const way = [
    { x: -50, y: 25 },
    { x: 150, y: 25 },
  ];
  expect(rubbed(scene, deal(scene), way, 8)).toEqual(["a"]);
  expect(rubbed(scene, deal(scene), [...way, { x: 250, y: 25 }], 8)).toEqual(["a", "c"]);
});

test("in the SVG it is an area in the color of its line", () => {
  const svg = svgOf(sceneOf(ink("k", KNOT)));
  expect(svg).toMatch(/<path [^>]*fill="#111214"/);
  expect(svg).not.toMatch(/stroke=|evenodd/);
});
