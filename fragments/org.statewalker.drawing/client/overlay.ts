// What lies over the drawing: the frame of what is selected with its handles, the lines that
// something was pulled to, and the box that a hand draws to select.

import type { Handle } from "../src/model/gestures.js";
import { at, corners, type Matrix, type Point } from "../src/model/matrix.js";
import type { Frame } from "../src/model/pick.js";
import type { Found } from "../src/model/reach.js";

const SVG = "http://www.w3.org/2000/svg";
/** How far from the frame is what turns it. */
const ARM = 26;
const CORNERS = ["nw", "ne", "se", "sw"] as const;
const SIDES = ["n", "e", "s", "w"] as const;
const CURSORS = ["ns", "nesw", "ew", "nwse"];

export interface Over {
  /** From the drawing to the screen. */
  m: Matrix;
  width: number;
  height: number;
  frame?: Frame | undefined;
  /** Whether it can be changed: it has handles then. */
  handles: boolean;
  /** How large a handle is for a finger or a pointer. */
  reach: number;
  lines?: Found["lines"];
  says?: string;
  marquee?: readonly [Point, Point] | undefined;
}

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function drawOver(svg: SVGSVGElement, over: Over): void {
  svg.replaceChildren();
  const add = (name: string, values: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(values)) e.setAttribute(key, String(value));
    if (text !== undefined) e.textContent = text;
    svg.append(e);
  };
  const { m, width, height, frame, reach } = over;
  for (const { x, y } of over.lines ?? []) {
    const p = at(m, x ?? 0, y ?? 0);
    add("line", {
      ...(x === undefined
        ? { x1: 0, x2: width, y1: p.y, y2: p.y }
        : { x1: p.x, x2: p.x, y1: 0, y2: height }),
      class: "stroke-destructive",
      "data-line": x === undefined ? "y" : "x",
    });
  }
  if (over.marquee) {
    const [a, b] = over.marquee;
    add("rect", {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
      class: "fill-primary/10 stroke-primary",
      "data-marquee": "",
    });
  }
  if (!frame) return;
  const points = corners(frame.m, frame.box).map((p) => at(m, p.x, p.y)) as [
    Point,
    Point,
    Point,
    Point,
  ];
  add("polygon", {
    points: points.map((p) => `${p.x},${p.y}`).join(" "),
    class: "pointer-events-none fill-none stroke-primary",
    "data-selected": "",
  });
  if (!over.handles) return;
  const [a, b, , d] = points;
  const wide = far(a, b);
  const high = far(a, d);
  const top = middle(a, b);
  const center = middle(a, points[2]);
  // away from what is framed, also when that is flat
  const long = far(top, center);
  const up = long
    ? { x: (top.x - center.x) / long, y: (top.y - center.y) / long }
    : wide
      ? { x: (b.y - a.y) / wide, y: (a.x - b.x) / wide }
      : { x: 0, y: -1 };
  const turn = { x: top.x + up.x * ARM, y: top.y + up.y * ARM };
  add("line", { x1: top.x, y1: top.y, x2: turn.x, y2: turn.y, class: "stroke-primary" });
  const handle = (id: Exclude<Handle, "body">, p: Point, cursor: string) => {
    const place = { cx: p.x, cy: p.y, x: p.x - 4.5, y: p.y - 4.5, width: 9, height: 9, r: 5 };
    add(id === "turn" ? "circle" : "rect", {
      ...Object.fromEntries(
        Object.entries(place).filter(([key]) =>
          id === "turn" ? ["cx", "cy", "r"].includes(key) : !["cx", "cy", "r"].includes(key),
        ),
      ),
      class: "pointer-events-none fill-white stroke-primary",
    });
    add("circle", {
      cx: p.x,
      cy: p.y,
      r: reach / 2,
      class: "fill-transparent",
      "data-handle": id,
      style: `cursor:${cursor}`,
    });
  };
  handle("turn", turn, "grab");
  // the sides first: a corner goes before them where both are
  const around: [Exclude<Handle, "body">, Point][] = [];
  // a small shape keeps room to be taken by, and a flat one has no handles for what it hasn't
  for (const [i, id] of SIDES.entries()) {
    const room = id === "n" || id === "s" ? wide : high;
    const flat = id === "n" || id === "s" ? !frame.box.h : !frame.box.w;
    if (room < reach * 3 || flat) continue;
    around.push([id, middle(points[i] as Point, points[(i + 1) % 4] as Point)]);
  }
  for (const [i, id] of CORNERS.entries())
    if (frame.box.w && frame.box.h && (id === "se" || Math.min(wide, high) >= reach * 1.5))
      around.push([id, points[i] as Point]);
  for (const [id, p] of around) {
    const angle = (Math.atan2(center.y - p.y, p.x - center.x) * 180) / Math.PI + 360;
    // a side pulls straight away from it, however the frame is turned
    const cursor = CURSORS[(Math.round(angle / 45) + 2) % 4];
    handle(id, p, `${cursor}-resize`);
  }
  if (over.says)
    add(
      "text",
      {
        x: turn.x + 14,
        y: turn.y + 4,
        class: "fill-neutral-900 stroke-white text-xs [paint-order:stroke] [stroke-width:3px]",
      },
      over.says,
    );
}
