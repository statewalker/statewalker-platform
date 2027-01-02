// The model alone: letters as a browser measures them, areas that cross themselves, and the order
// in which MapLibre's layers keep the drawing's.

import { expect, test, vi } from "vitest";
import { linesOf, widthOf } from "../src/model/letters.js";
import { partsOf } from "../src/model/parts.js";
import { type Node, Scene } from "../src/model/scene.js";
import { deal } from "../src/model/slots.js";

const node = (id: string, kind: string, order: string, more: Partial<Node> = {}): Node => ({
  id,
  kind,
  parent: null,
  order,
  m: [1, 0, 0, 1, 0, 0],
  style: { fill: "#ff4f00" },
  props: { w: 100, h: 100 },
  ...more,
});

test("lines are broken with the widths a browser recorded, pairs of letters too", () => {
  expect(widthOf("AV", 1000, 400)).toBeLessThan(widthOf("A", 1000, 400) + widthOf("V", 1000, 400));
  expect(linesOf("one two three four", 16, 400, 70)).toEqual(["one two ", "three ", "four"]);
  expect(linesOf("Привет, мир", 16, 400, 1000)).toEqual(["Привет, мир"]);
  // nobody else in the same Worker is told that there is a canvas
  expect("OffscreenCanvas" in globalThis).toBe(false);
});

test("a path that crosses itself is areas that don't, with their holes", () => {
  const points = [
    [0, 0],
    [100, 0],
    [0, 100],
    [100, 100],
  ].map(([x, y]) => ({ x, y }));
  const scene = new Scene([
    node("bow", "path", "a0", { props: { pieces: [{ closed: true, points }] } }),
  ]);
  const [part] = partsOf(scene.get("bow") as Node, scene, 1);
  expect(part?.pass === "f" && part.areas).toHaveLength(2);
  const square = (by: number) => ({
    closed: true,
    points: [
      { x: by, y: by },
      { x: 100 - by, y: by },
      { x: 100 - by, y: 100 - by },
      { x: by, y: 100 - by },
    ],
  });
  const ring = new Scene([
    node("ring", "path", "a0", { props: { pieces: [square(0), square(20)] } }),
  ]);
  const [one] = partsOf(ring.get("ring") as Node, ring, 1);
  expect(one?.pass === "f" && one.areas.map((area) => area.length)).toEqual([2]);
});

test("objects share a slot where that keeps their order", () => {
  const far = (x: number): Partial<Node> => ({ m: [1, 0, 0, 1, x, 0] });
  const slots = (nodes: Node[]) => {
    const { all, count } = deal(new Scene(nodes));
    return { count, slots: Object.fromEntries([...all.values()].map((p) => [p.id, p.slot])) };
  };
  const line = { style: { fill: "#fff", stroke: "#000" } };
  // areas over areas need one slot only; an area over a line needs the next, unless it lies apart
  expect(slots([node("a", "rectangle", "a0"), node("b", "rectangle", "a1")]).count).toBe(1);
  expect(
    slots([
      node("a", "rectangle", "a0", line),
      node("b", "rectangle", "a1"),
      node("c", "rectangle", "a2", far(500)),
    ]),
  ).toEqual({ count: 2, slots: { a: 0, b: 1, c: 0 } });
});

test("two arrows that follow each other, and one that follows its own group, have an end", () => {
  const arrow = (id: string, from: string, parent: string | null = null) =>
    node(id, "arrow", "a0", { parent, props: { from: { node: from }, to: { x: 50, y: 50 } } });
  const scene = new Scene([
    arrow("a", "b"),
    arrow("b", "a"),
    node("g", "group", "a1", { props: {} }),
    arrow("c", "g", "g"),
  ]);
  expect(deal(scene).all.size).toBe(3);
});

test("lines break in a page where they break on the server, whatever its canvas measures", async () => {
  const text = "A longer text that breaks into several lines, as words come and go.";
  const lines = linesOf(text, 20, 400, 180);
  class Other {
    getContext = () => ({ font: "", measureText: (t: string) => ({ width: t.length * 30 }) });
  }
  vi.resetModules();
  vi.stubGlobal("OffscreenCanvas", Other);
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Gecko/20100101 Firefox/150.0" });
  try {
    const page = await import("../src/model/letters.js");
    expect(page.linesOf(text, 20, 400, 180)).toEqual(lines);
    expect(globalThis.OffscreenCanvas).toBe(Other);
    expect(navigator.userAgent).toContain("Firefox");
  } finally {
    vi.unstubAllGlobals();
  }
});

test("dashes that nobody sees, and far too many of them, are a line", () => {
  const lined = (dash: number[], size: number) => {
    const props = { w: size, h: size };
    const scene = new Scene([
      node("a", "rectangle", "a0", { style: { stroke: "red", dash }, props }),
    ]);
    const [part] = partsOf(scene.get("a") as Node, scene, 1);
    return part?.pass === "l" ? part.lines.length : 0;
  };
  expect(lined([5, 5], 100)).toBe(40);
  expect(lined([0.01, 0.01], 200_000)).toBe(1);
  expect(lined([1, 1], 1_000_000)).toBe(1);
  expect(lined([0.3, 0, 0, 0, 0, 0, 0, 0.3], 20_000)).toBe(1);
});

test("arrows that follow each other are worked out once each", () => {
  const arrow = (i: number, to: number) =>
    node(`a${i}`, "arrow", `a${i}`, {
      props: { from: { node: `a${to}` }, to: { node: `a${to}` } },
    });
  const ends = node("a0", "rectangle", "a0");
  const chain = Array.from({ length: 300 }, (_, i) => arrow(i + 1, i));
  expect(deal(new Scene([ends, ...chain])).all.size).toBeGreaterThan(50);
  // and in a ring
  deal(new Scene([...chain, arrow(0, 300)]));
});

test("groups in each other without end are shown, the deepest at the top", () => {
  const all = Array.from({ length: 3000 }, (_, i) =>
    node(`g${i}`, "group", "a0", { parent: i ? `g${i - 1}` : null, props: {} }),
  );
  const scene = new Scene(all.reverse());
  expect([...scene.under(null)]).toHaveLength(3000);
  deal(scene);
});
