// @vitest-environment jsdom
// The hand in the page, on a drawing that answers as the runtime does: what a pointer, the wheel and
// the keys ask for, and what the page draws until the tiles have it. What MapLibre would draw is
// written down instead.

import { afterEach, expect, test, vi } from "vitest";
import type { Board, Live } from "../client/board.js";
import { Canvas } from "../client/canvas.js";
import type { Step } from "../src/api.js";
import { dropped, type Made, madeBy, type Press, press, reachOf, selectedOf } from "../src/hand.js";
import { runStep } from "../src/model/edits.js";
import type { Keys } from "../src/model/gestures.js";
import { boundsOf } from "../src/model/kinds.js";
import type { Point } from "../src/model/matrix.js";
import { Scene } from "../src/model/scene.js";
import { deal } from "../src/model/slots.js";
import type { Camera, EditorModel, HandModel } from "../src/views.js";

const SIZE = { width: 800, height: 600 };
const box = (id: string, x: number, y: number): Step => ({
  do: "create",
  id,
  kind: "rectangle",
  x,
  y,
  style: { fill: "#ff4f00" },
  props: { w: 100, h: 60 },
});
const made = new Set<Canvas>();
afterEach(() => {
  for (const canvas of made) canvas.dispose();
  made.clear();
});

/** A page of 800 by 600 that looks at the drawing's origin. */
function open({ reading = false, slow = 0 } = {}) {
  const scene = new Scene();
  for (const step of [box("a", 0, 0), box("b", 300, 7)]) runStep(scene, step);
  let rev = 1;
  const hand = { camera: { x: 0, y: 0, zoom: 1 }, ids: [] as string[] } as HandModel;
  const look = () => {
    hand.selected = selectedOf(scene, hand.ids);
  };
  look();
  const asked: [string, Record<string, unknown>][] = [];
  const answers: Record<string, (input: never) => void> = {
    press({ n, on }: { n: number; on: Press }) {
      const taken = press(scene, deal(scene), { ...on, ids: hand.ids });
      hand.ids = taken.ids;
      hand.lifted = taken.lifted ? { ...taken.lifted, n } : null;
    },
    keys({ keys }: { keys: Keys }) {
      const { lifted } = hand;
      const reach = lifted && reachOf(scene, deal(scene), lifted.grab, keys);
      if (lifted && reach) hand.lifted = { ...lifted, keys, reach };
    },
    drop({ n, at, keys, way }: { n: number; at?: Point; keys: Keys; way?: string }) {
      const { lifted } = hand;
      hand.lifted = null;
      hand.dropped = { n };
      if (!at || !lifted) return;
      const steps = dropped(scene, deal(scene), {
        grab: lifted.grab,
        keys,
        at,
        ...(way !== undefined && { way }),
      });
      hand.ids = steps.flatMap((step) => runStep(scene, step));
      hand.dropped = { n, rev: ++rev };
    },
  };
  Object.assign(answers, {
    make(what: Made) {
      const step = madeBy(scene, { ...what, ids: [] }) as Step;
      hand.ids = runStep(scene, step);
      hand.rev = ++rev;
    },
    edit({ steps }: { steps: Step[] }) {
      for (const step of steps) runStep(scene, step);
      hand.rev = ++rev;
    },
  });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.getBoundingClientRect = () => new DOMRect(0, 0, SIZE.width, SIZE.height);
  const place = document.createElement("div");
  place.append(svg);
  document.body.replaceChildren(place);
  const drawn: { live: readonly Live[]; at: unknown; instead: boolean }[] = [];
  const settled: (number | undefined)[] = [];
  const board: Board = {
    look: vi.fn(),
    show: vi.fn(),
    draw: (live, scene, instead) =>
      drawn.push({
        live,
        instead,
        at: live.map(({ id }) => {
          const node = scene.get(id);
          const at = node && boundsOf(node, scene);
          return at && [at.x, at.y, at.w, at.h].map(Math.round);
        }),
      }),
    without: vi.fn(),
    settle: async (rev) => void settled.push(rev),
    resize: vi.fn(),
    dispose: vi.fn(),
  };
  const went: Camera[] = [];
  const canvas = new Canvas({
    svg,
    board,
    shared: () => ({ slots: 1, box: { x: 0, y: 0, w: 1600, h: 600 } }) as EditorModel,
    hand: () => (reading ? undefined : hand),
    async run(action, context = {}) {
      asked.push([action, context as Record<string, unknown>]);
      if (slow) await new Promise((r) => setTimeout(r, slow));
      answers[action]?.(context as never);
      look();
      return true;
    },
    read: async () => [],
    label: () => "Text",
    going: (camera) => void went.push(camera),
    changed: () => {},
  });
  made.add(canvas);
  const rest = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  /** Where a place of the drawing is on the screen. */
  const on = (x: number, y: number) => {
    const { camera } = canvas;
    return {
      clientX: (x - camera.x) * camera.zoom + SIZE.width / 2,
      clientY: (y - camera.y) * camera.zoom + SIZE.height / 2,
    };
  };
  const point = (type: string, x: number, y: number, more: object = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...on(x, y), ...more });
    const {
      pointerId = 1,
      pointerType = "mouse",
      handle,
    } = more as Partial<PointerEvent> & {
      handle?: string;
    };
    Object.assign(event, { pointerId, pointerType });
    (handle ? svg.querySelector(`[data-handle=${handle}]`) : svg)?.dispatchEvent(event);
  };
  return { scene, hand, canvas, svg, asked, drawn, settled, went, point, rest };
}

test("what is taken is drawn by the page while it moves, and by the tiles once they have it", async () => {
  const { point, rest, drawn, settled, scene, asked, svg } = open();
  point("pointerdown", 50, 30);
  await rest();
  point("pointermove", 51, 30);
  await rest();
  expect(drawn).toEqual([]); // not far enough to be a drag
  point("pointermove", 130, 35);
  await rest();
  // pulled to the line of the other, 7 down
  expect(drawn.at(-1)).toEqual({
    live: [{ id: "a", slot: 0 }],
    at: [[80, 7, 100, 60]],
    instead: true,
  });
  expect(svg.querySelector("[data-line=y]")).not.toBeNull();
  point("pointerup", 130, 35);
  await rest();
  expect(asked.map(([action]) => action)).toEqual(["press", "drop"]);
  expect(settled).toEqual([2]);
  const a = scene.get("a");
  expect(a && boundsOf(a, scene)).toMatchObject({ x: 80, y: 7 });
});

test("a hand that is faster than the answer drops where it let go", async () => {
  const { point, rest, scene, settled } = open({ slow: 60 });
  point("pointerdown", 50, 30);
  point("pointermove", 90, 230);
  point("pointerup", 90, 230);
  await rest(200);
  const a = scene.get("a");
  expect(a && boundsOf(a, scene)).toMatchObject({ x: 40, y: 200 });
  expect(settled).toEqual([2]);
});

test("other keys reach other places: straight with Shift, a copy with Alt", async () => {
  const { point, rest, drawn, asked } = open();
  point("pointerdown", 50, 30);
  await rest();
  point("pointermove", 150, 300, { shiftKey: true });
  await rest();
  expect(asked.at(-1)).toEqual(["keys", { n: 1, keys: { shift: true, alt: false, ctrl: false } }]);
  point("pointermove", 151, 300, { altKey: true });
  await rest();
  // the copy only: what it was made of is still in the tiles
  expect(drawn.at(-1)).toMatchObject({ instead: false, at: [[101, 270, 100, 60]] });
});

test("a handle sizes, and what it says stands beside it", async () => {
  const { point, rest, scene, svg } = open();
  point("pointerdown", 50, 30);
  point("pointerup", 50, 30);
  await rest();
  point("pointerdown", 100, 60, { handle: "se" });
  await rest();
  point("pointermove", 150, 80);
  await rest();
  expect(svg.querySelector("text")?.textContent).toBe("150 × 80");
  point("pointerup", 150, 80);
  await rest();
  expect(scene.get("a")?.props).toMatchObject({ w: 150, h: 80 });
});

test("from nothing, a pointer draws a box to select with, and a finger moves the view", async () => {
  const { point, rest, asked, svg, went } = open();
  point("pointerdown", -50, -50);
  await rest();
  point("pointermove", 200, 200);
  await rest();
  expect(svg.querySelector("[data-marquee]")).not.toBeNull();
  point("pointerup", 200, 200);
  await rest();
  expect(asked.at(-1)).toEqual([
    "select",
    { box: { x: -50, y: -50, w: 250, h: 250 }, more: false },
  ]);
  point("pointerdown", -50, -50, { pointerType: "touch" });
  await rest();
  point("pointermove", -40, -45, { pointerType: "touch" });
  expect(went.at(-1)).toEqual({ x: -10, y: -5, zoom: 1 });
});

test("two fingers bring it nearer, around the place between them", async () => {
  const { point, canvas, asked } = open();
  point("pointerdown", -100, 0, { pointerType: "touch" });
  point("pointerdown", 100, 0, { pointerType: "touch", pointerId: 2 });
  point("pointermove", 300, 0, { pointerType: "touch", pointerId: 2 });
  expect(canvas.camera.zoom).toBe(2);
  // what was between the fingers still is
  expect(canvas.camera.x).toBeCloseTo(-50);
  await Promise.resolve();
  expect(asked.filter(([action]) => action === "select")).toEqual([]);
});

test("the wheel moves the view, and with Ctrl brings it nearer to the pointer", () => {
  const { svg, canvas, went } = open();
  const wheel = (init: WheelEventInit) =>
    svg.dispatchEvent(new WheelEvent("wheel", { cancelable: true, ...init }));
  wheel({ deltaX: 10, deltaY: 20 });
  expect(went.at(-1)).toEqual({ x: 10, y: 20, zoom: 1 });
  wheel({ deltaY: -50, ctrlKey: true, clientX: 500, clientY: 300 });
  const { x, y, zoom } = canvas.camera;
  expect(zoom).toBeGreaterThan(1.3);
  expect(x + 100 / zoom).toBeCloseTo(110);
  expect(y).toBeCloseTo(20);
  canvas.fitAll();
  expect(canvas.camera).toMatchObject({ x: 800, y: 300 });
  expect(canvas.camera.zoom).toBeCloseTo(0.44);
});

test("the keys move, remove and leave; whoever only reads moves the view", async () => {
  const { point, rest, asked, svg, hand } = open();
  const key = (key: string, init: KeyboardEventInit = {}) =>
    svg.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
  point("pointerdown", 50, 30);
  point("pointerup", 50, 30);
  await rest();
  key("ArrowRight", { shiftKey: true });
  expect(asked.at(-1)).toEqual([
    "edit",
    { steps: [{ do: "transform", ids: ["a"], move: [10, 0] }] },
  ]);
  key("Backspace");
  expect(asked.at(-1)?.[1]).toEqual({ steps: [{ do: "remove", ids: ["a"] }] });
  hand.inGroup = "g";
  key("Escape");
  expect(asked.at(-1)).toEqual(["select", { ids: ["g"], out: true }]);

  const reader = open({ reading: true });
  reader.point("pointerdown", 50, 30);
  reader.point("pointermove", 60, 30);
  expect(reader.went.at(-1)).toMatchObject({ x: -10 });
  expect(reader.asked).toEqual([]);
});

test("a shape is drawn once: a click makes one of a usual size, and then the hand selects again", async () => {
  const { point, rest, scene, canvas, hand, drawn } = open();
  canvas.take("rectangle");
  point("pointerdown", -200, -200);
  await rest();
  point("pointermove", -150, -160);
  await rest();
  // beside what the tiles have
  expect(drawn.at(-1)).toMatchObject({ instead: false, at: [[-200, -200, 50, 40]] });
  point("pointerup", -150, -160);
  await rest();
  expect(scene.nodes.size).toBe(3);
  expect(scene.get(hand.ids[0])).toMatchObject({ kind: "rectangle", props: { w: 50, h: 40 } });
  expect(canvas.tool).toBe("select");
  canvas.next = { fill: "#123456", stroke: "none" };
  canvas.take("ellipse");
  point("pointerdown", -200, 100);
  point("pointerup", -200, 100);
  await rest();
  expect(scene.get(hand.ids[0])).toMatchObject({
    style: { fill: "#123456" },
    props: { w: 120, h: 80 },
  });
});

test("an arrow shows what it holds on to, and a click alone makes none", async () => {
  const { point, rest, scene, canvas, hand, svg } = open();
  canvas.take("arrow");
  point("pointerdown", 50, 30);
  await rest();
  point("pointermove", 350, 40);
  await rest();
  expect(svg.querySelectorAll("[data-held]")).toHaveLength(2);
  point("pointerup", 350, 40);
  await rest();
  expect(scene.get(hand.ids[0])?.props).toEqual({ from: { node: "a" }, to: { node: "b" } });
  expect(svg.querySelectorAll("[data-handle]")).toHaveLength(3);
  point("pointerdown", 200, 20, { handle: "bow" });
  await rest();
  point("pointermove", 200, 120);
  point("pointerup", 200, 120);
  await rest();
  expect(scene.get(hand.ids[0])?.props.bow).not.toBe(0);
  canvas.take("arrow");
  point("pointerdown", 0, 200);
  point("pointerup", 0, 200);
  await rest();
  expect(scene.nodes.size).toBe(3);
});

test("the pen: points, a pull that bends, closed on the first; Escape gives up", async () => {
  const { point, rest, scene, canvas, hand, svg, asked } = open();
  const key = (key: string) => svg.dispatchEvent(new KeyboardEvent("keydown", { key }));
  const click = (x: number, y: number) => {
    point("pointerdown", x, y);
    point("pointerup", x, y);
  };
  canvas.take("path");
  click(-300, -200);
  click(-200, -200);
  point("pointerdown", -200, -100);
  point("pointermove", -240, -100);
  point("pointerup", -240, -100);
  click(-100, -100);
  key("Backspace");
  click(-298, -199);
  await rest();
  expect(scene.get(hand.ids[0])).toMatchObject({
    m: [1, 0, 0, 1, -300, -200],
    props: {
      pieces: [
        {
          closed: true,
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 100, y: 100, in: [40, 0], out: [-40, 0] },
          ],
        },
      ],
    },
  });
  canvas.take("path");
  click(-300, 200);
  click(-200, 200);
  key("Escape");
  await rest();
  expect(asked.filter(([action]) => action === "make")).toHaveLength(1);
  // one that ends where its last point is stays open
  click(-300, 200);
  click(-200, 200);
  click(-200, 200);
  await rest();
  expect(scene.get(hand.ids[0])?.props.pieces[0]).toEqual({
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
  });
});

test("a text is written in its place; one without words is none, and one emptied goes", async () => {
  const { point, rest, scene, canvas, hand, svg } = open();
  const field = () => document.querySelector("textarea") as HTMLTextAreaElement;
  const write = async (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event("input"));
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await rest();
  };
  canvas.take("text");
  point("pointerdown", -300, 200);
  point("pointermove", -100, 240);
  point("pointerup", -100, 240);
  await rest();
  expect(document.activeElement).toBe(field());
  expect(field().style.width).toBe("200px");
  await write("Ten words that are longer than the column they are in");
  expect(field()).toBeNull();
  expect(scene.get(hand.ids[0])).toMatchObject({ kind: "text", props: { w: 200, size: 20 } });

  svg.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(field().value).toMatch(/^Ten words/);
  await write("Two");
  expect(scene.get(hand.ids[0])?.props.text).toBe("Two");
  svg.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  await write(" ");
  expect(scene.nodes.size).toBe(2);

  canvas.take("text");
  point("pointerdown", -300, 200);
  point("pointerup", -300, 200);
  await rest();
  await write("");
  expect(scene.nodes.size).toBe(2);
});

test("by the keys: a cross, Enter, and Enter again; the points of a path one after another", async () => {
  const { rest, scene, canvas, hand, svg } = open();
  const key = async (key: string, init: KeyboardEventInit = {}) => {
    svg.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
    await rest();
  };
  canvas.take("rectangle");
  await key("ArrowUp");
  expect(svg.querySelector("[data-cross]")).not.toBeNull();
  await key("ArrowUp", { shiftKey: true });
  await key("Enter");
  await key("ArrowRight", { shiftKey: true });
  await key("ArrowDown", { shiftKey: true });
  await key("Enter");
  expect(scene.get(hand.ids[0])).toMatchObject({
    m: [1, 0, 0, 1, 0, -100],
    props: { w: 100, h: 100 },
  });
  canvas.take("path");
  await key("Enter");
  await key("ArrowRight");
  await key("Enter");
  await key("Enter");
  const points = () => scene.get(hand.ids[0])?.props.pieces?.[0].points;
  expect(points()).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
  await key("Enter");
  await key("Tab");
  await key("Tab");
  await key("ArrowDown");
  expect(points()?.[1]).toEqual({ x: 10, y: 1 });
  canvas.remove();
  await rest();
  expect(scene.nodes.size).toBe(3);
});
