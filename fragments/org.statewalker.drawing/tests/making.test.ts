// Things made by drawing them, and arrows and paths changed by their points: where the hand can go,
// and what is there when it lets go. And the drawing as an SVG picture.

import { expect, test } from "vitest";
import type { Step } from "../src/api.js";
import { dropped, holderFor, madeBy, type Press, press, selectedOf } from "../src/hand.js";
import { runStep } from "../src/model/edits.js";
import type { Keys } from "../src/model/gestures.js";
import { boundsOf } from "../src/model/kinds.js";
import { flat, type Piece, pieces } from "../src/model/outline.js";
import { gripMoved, isSmooth, pointed, rounded, without } from "../src/model/points.js";
import { Scene } from "../src/model/scene.js";
import { deal } from "../src/model/slots.js";
import { svgOf } from "../src/model/svg.js";

const SEEN = { x: -2000, y: -2000, w: 4000, h: 4000 };
const rect = (id: string, x: number, y: number, w = 100, h = 60, more: object = {}): Step =>
  ({
    do: "create",
    id,
    kind: "rectangle",
    x,
    y,
    style: { fill: "#ff4f00" },
    props: { w, h },
    ...more,
  }) as Step;
const sceneOf = (...steps: Step[]) => {
  const scene = new Scene();
  for (const step of steps) runStep(scene, step);
  return scene;
};
/** A hand that comes down at `from` and lets go at `to`, as the page and the server do it. */
function hand(
  scene: Scene,
  from: [number, number],
  to: [number, number],
  more: Partial<Press> = {},
  keys: Keys = {},
) {
  const on = { ids: [], zoom: 1, seen: SEEN, ...more, at: { x: from[0], y: from[1] }, keys };
  const { lifted, ids } = press(scene, deal(scene), on);
  if (!lifted) return { ids };
  const drop = { grab: lifted.grab, keys, at: { x: to[0], y: to[1] } };
  const made = dropped(scene, deal(scene), drop).flatMap((step) => runStep(scene, step));
  return { ids, made, lifted, node: scene.get(made[0]) };
}
const make = (kind: "rectangle" | "ellipse" | "arrow") => ({
  make: { kind, style: { stroke: "#111214", width: 2 } },
});

test("a shape is drawn from corner to corner, even with Shift, from its middle with Alt", () => {
  const box = (to: [number, number], keys?: Keys) => {
    const scene = sceneOf();
    const { node } = hand(scene, [10, 20], to, make("ellipse"), keys);
    return node && boundsOf(node, scene);
  };
  expect(box([110, 70])).toEqual({ x: 10, y: 20, w: 100, h: 50 });
  expect(box([-40, 0])).toEqual({ x: -40, y: 0, w: 50, h: 20 });
  const even = box([110, 90], { shift: true });
  expect(even?.w).toBeCloseTo(even?.h ?? 0);
  expect(box([60, 50], { alt: true })).toEqual({ x: -40, y: -10, w: 100, h: 60 });
});

test("its corner is pulled to the sides of others", () => {
  const scene = sceneOf(rect("a", 300, 200));
  const { node } = hand(scene, [0, 0], [297, 150], make("rectangle"));
  expect(node?.props).toEqual({ w: 300, h: 150 });
});

test("it goes into the group gone into, or into the layer selected", () => {
  const scene = sceneOf(
    rect("a", 0, 0),
    { do: "group", ids: ["a"], id: "g" },
    { do: "transform", ids: ["g"], move: [500, 0], scale: [2, 2], about: [0, 0] },
    { do: "create", id: "l", kind: "layer" },
  );
  const { node } = hand(scene, [10, 10], [60, 40], { ...make("rectangle"), inGroup: "g" });
  expect(node?.parent).toBe("g");
  expect(node && boundsOf(node, scene)).toEqual({ x: 10, y: 10, w: 50, h: 30 });
  expect(holderFor(scene, ["l"])).toBe("l");
  runStep(scene, { do: "set", ids: ["l"], locked: true });
  expect(holderFor(scene, ["l"])).toBeNull();
  const step = madeBy(scene, {
    kind: "text",
    props: { text: "Hi" },
    m: [1, 0, 0, 1, 700, 0],
    ids: [],
    inGroup: "g",
  });
  runStep(scene, { ...step, id: "t" } as Step);
  const text = scene.get("t");
  expect(text && boundsOf(text, scene)).toMatchObject({ x: 700, y: 0 });
});

test("what a page says of something to make is checked", () => {
  const scene = sceneOf();
  const bad = { make: { kind: "text", style: {} } } as unknown as Partial<Press>;
  expect(hand(scene, [0, 0], [9, 9], bad)).toEqual({ ids: [] });
  const wrong = { make: { kind: "arrow", style: { width: "x" } } } as unknown as Partial<Press>;
  expect(hand(scene, [0, 0], [9, 9], wrong)).toEqual({ ids: [] });
  const m = [1, 0, 0, 1, 0, 0] as const;
  expect(madeBy(scene, { kind: 3 as never, props: {}, m, ids: [] })).toBeUndefined();
});

test("an arrow holds on to what its ends are on, not to what is around both", () => {
  const scene = sceneOf(
    rect("room", 0, 0, 1000, 800),
    rect("stove", 700, 100),
    rect("bed", 100, 500),
  );
  const ends = (from: [number, number], to: [number, number], keys?: Keys) =>
    hand(scene, from, to, make("arrow"), keys).node?.props;
  expect(ends([150, 530], [750, 130])).toEqual({ from: { node: "bed" }, to: { node: "stove" } });
  expect(ends([400, 400], [750, 130])).toEqual({
    from: { x: 400, y: 400 },
    to: { node: "stove" },
  });
  expect(ends([150, 530], [750, 130], { ctrl: true })).toEqual({
    from: { x: 150, y: 530 },
    to: { x: 750, y: 130 },
  });
  // from outside into the room, it is the room
  expect(ends([-300, 400], [400, 400])).toMatchObject({ to: { node: "room" } });
});

test("it follows both of its shapes, and lets go where its end is pulled away", () => {
  const scene = sceneOf(rect("a", 0, 0), rect("b", 500, 0), rect("c", 500, 500), {
    do: "create",
    id: "arrow",
    kind: "arrow",
    props: { from: { node: "a" }, to: { node: "b" } },
  });
  const ends = () => selectedOf(scene, ["arrow"]).ends;
  const before = ends();
  runStep(scene, { do: "transform", ids: ["a"], move: [0, 300] });
  runStep(scene, { do: "transform", ids: ["b"], move: [200, 0] });
  expect(ends()?.from.y).toBeGreaterThan((before?.from.y ?? 0) + 100);
  expect(ends()?.to.x).toBeGreaterThan((before?.to.x ?? 0) + 100);

  const pull = (handle: "from" | "to" | "bow", to: [number, number], keys?: Keys) => {
    const { x = 0, y = 0 } = ends()?.[handle] ?? {};
    return hand(scene, [x, y], to, { ids: ["arrow"], handle }, keys);
  };
  const { lifted } = pull("to", [550, 530]);
  expect(lifted?.holds).toEqual(["a", "b", "c"]);
  expect(scene.get("arrow")?.props.to).toEqual({ node: "c" });
  pull("to", [300, 900]);
  expect(scene.get("arrow")?.props.to).toEqual({ x: 300, y: 900 });
  expect(ends()?.to.x).toBeCloseTo(300, -1.5);
  const at = ends()?.bow ?? { x: 0, y: 0 };
  pull("bow", [at.x + 80, at.y]);
  expect(Math.hypot((ends()?.bow.x ?? 0) - at.x, (ends()?.bow.y ?? 0) - at.y)).toBeGreaterThan(20);
  pull("bow", [0, 0], { shift: true });
  expect(scene.get("arrow")?.props.bow).toBe(0);
});

const CURVE: Piece[] = [
  {
    points: [
      { x: 0, y: 0, out: [50, 0] },
      { x: 100, y: 100, in: [-30, -40], out: [30, 40] },
      { x: 200, y: 0 },
    ],
  },
];

test("a point of a path is pulled, and its handles turn together unless Alt is held", () => {
  const scene = sceneOf({
    do: "create",
    id: "p",
    kind: "path",
    x: 10,
    y: 10,
    style: { stroke: "#111214" },
    props: { pieces: CURVE },
  });
  hand(scene, [110, 110], [130, 110], { ids: ["p"], handle: "point:0:1" }, { ctrl: true });
  expect(scene.get("p")?.props.pieces[0].points[1]).toMatchObject({ x: 120, y: 100 });
  hand(scene, [150, 150], [170, 110], { ids: ["p"], handle: "out:0:1" });
  const [, smooth] = scene.get("p")?.props.pieces[0].points ?? [];
  expect(smooth).toEqual({ x: 120, y: 100, in: [-50, 0], out: [50, 0] });
  expect(hand(scene, [0, 0], [9, 9], { ids: ["p"], handle: "point:0:9" }).made).toBeUndefined();
  const alone = gripMoved(CURVE, "out", [0, 1], [0, 60], true)[0]?.points[1];
  expect(alone).toMatchObject({ in: [-30, -40], out: [30, 100] });
});

test("points are added where the path stays as it is, taken away, and rounded", () => {
  const cut = pointed(CURVE, { x: 45, y: 22 }, 10);
  expect(cut?.spot).toEqual([0, 1]);
  expect(cut?.pieces[0]?.points).toHaveLength(4);
  const length = (all: readonly Piece[]) =>
    (flat(pieces(all), 200)[0] ?? []).reduce(
      (sum, p, i, ring) =>
        sum + (i ? Math.hypot(p.x - (ring[i - 1]?.x ?? 0), p.y - (ring[i - 1]?.y ?? 0)) : 0),
      0,
    );
  expect(length(cut?.pieces ?? [])).toBeCloseTo(length(CURVE), 1);
  expect(pointed(CURVE, { x: 0, y: 90 }, 10)).toBeUndefined();

  const corner = rounded(CURVE, [0, 1]);
  expect(corner[0]?.points[1]).toEqual({ x: 100, y: 100 });
  const again = rounded(corner, [0, 1])[0]?.points[1];
  expect(again && isSmooth(again)).toBe(true);
  expect(without(CURVE, [0, 1])[0]?.points).toHaveLength(2);
  expect(without(without(CURVE, [0, 1]), [0, 0])).toEqual([]);
});

test("the SVG says what is drawn, in its order, and nothing that is hidden", () => {
  const scene = sceneOf(
    rect("a", 10, 10, 100, 60, { name: 'Wall "1" & <b>' }),
    rect("gone", 0, 900),
    {
      do: "create",
      id: "t",
      kind: "text",
      x: 20,
      y: 20,
      props: { text: "a < b\nsecond", size: 20, align: "right" },
    },
    {
      do: "create",
      kind: "arrow",
      props: { from: { node: "a" }, to: { x: 400, y: 40 } },
      style: { stroke: "#00f" },
    },
    { do: "group", ids: ["a", "t"], id: "g" },
    { do: "style", ids: ["g"], style: { opacity: 0.5 } },
    { do: "set", ids: ["gone"], hidden: true },
  );
  const svg = svgOf(scene);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="[-\d. ]+" width=/);
  expect(svg).toContain("<title>Wall &quot;1&quot; &amp; &lt;b&gt;</title>");
  expect(svg).toContain(">a &lt; b</tspan>");
  expect(svg).toContain('<g opacity="0.5">');
  expect(svg).not.toContain("900");
  // the arrow is over the group
  expect(svg.indexOf('stroke="#00f"')).toBeGreaterThan(svg.indexOf("second"));
  expect(svgOf(new Scene())).toContain('viewBox="0 0 1 1"');
});

test("one area is cut out of others, and no word and no line", () => {
  const scene = sceneOf(
    rect("under", 0, 0, 100, 100),
    rect("inside", 40, 40, 10, 10),
    rect("apart", 500, 0, 100, 100),
    { do: "create", id: "word", kind: "text", x: 30, y: 30, props: { text: "Hi" } },
    rect("knife", 30, 30, 30, 30),
  );
  const ids: string[] = [];
  const cut = scene.change(() => ids.push(...runStep(scene, { do: "cut", by: "knife" })));
  expect(ids).toEqual(["under"]);
  expect(cut.map((c) => c.id).sort()).toEqual(["inside", "knife", "under"]);
  const under = scene.get("under");
  expect(under?.kind).toBe("path");
  expect(under?.props.pieces).toHaveLength(2);
  expect([...scene.nodes.keys()]).toEqual(["under", "apart", "word"]);
  // one that stays, and only what is named
  runStep(scene, rect("k2", 550, 50, 10, 200) as never);
  runStep(scene, { do: "cut", by: "k2", ids: ["apart"], keep: true });
  expect(scene.get("k2")).toBeDefined();
  expect(boundsOf(scene.get("apart") as never, scene)).toMatchObject({ x: 500, w: 100, h: 100 });
  expect(() => runStep(scene, { do: "cut", by: "word" })).toThrow();
});
