// What lies over the drawing: the frame of what is selected with its handles, the lines that
// something was pulled to, and the box that a hand draws to select.

import type { Ends } from "../src/hand.js";
import type { Handle } from "../src/model/gestures.js";
import { at, type Box, corners, type Matrix, type Point } from "../src/model/matrix.js";
import type { Piece } from "../src/model/outline.js";
import type { Frame } from "../src/model/pick.js";
import { gripAt, type Spot } from "../src/model/points.js";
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
  /** The page of a picture. */
  page?: Box | null | undefined;
  /** Whether the lines are shown that places are measured from. */
  zero?: boolean;
  lines?: Found["lines"];
  says?: string;
  marquee?: readonly [Point, Point] | undefined;
  /** An arrow's, in place of a frame. */
  ends?: Ends | undefined;
  /** What an arrow's end holds on to. */
  held?: readonly Frame[];
  /** The points of the path that is open. */
  grips?: readonly Shown[] | undefined;
  /** Where the keys put the next point, on the screen. */
  cross?: Point | undefined;
}
/** A grip of a path's point, in the drawing; `of`: the point whose handle it is. */
export interface Shown {
  id: string;
  at: Point;
  of?: Point | undefined;
  picked?: boolean;
}
/** The grips of a path's points: the handles only of the one picked. */
export function gripsOf(pieces: readonly Piece[], m: Matrix, picked?: Spot): Shown[] {
  const out: Shown[] = [];
  for (const [i, { points }] of pieces.entries())
    for (const [j, anchor] of points.entries()) {
      const of = at(m, anchor.x, anchor.y);
      const its = picked?.[0] === i && picked[1] === j;
      out.push({ id: `point:${i}:${j}`, at: of, picked: its });
      if (!its) continue;
      for (const grip of ["in", "out"] as const)
        if (anchor[grip]) {
          const { x, y } = gripAt(pieces, grip, [i, j]) as Point;
          out.push({ id: `${grip}:${i}:${j}`, at: at(m, x, y), of });
        }
    }
  return out;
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
  if (over.page) {
    const { x, y, w, h } = over.page;
    const [a, b] = [at(m, x, y), at(m, x + w, y + h)];
    add("rect", {
      ...{ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y },
      class: "pointer-events-none fill-none stroke-neutral-400 [stroke-dasharray:4_4]",
      "data-page": "",
    });
  }
  if (over.zero) {
    const { x, y } = at(m, 0, 0);
    add("path", {
      d: `M${x} 0V${height}M0 ${y}H${width}`,
      class: "pointer-events-none fill-none stroke-neutral-400 [stroke-dasharray:1_4]",
      "data-zero": "",
    });
    add(
      "text",
      { x: x + 4, y: y - 4, class: "pointer-events-none fill-neutral-500 text-[10px]" },
      "0",
    );
  }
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
  for (const { m: its, box } of over.held ?? [])
    add("polygon", {
      points: corners(its, box)
        .map((p) => at(m, p.x, p.y))
        .map((p) => `${p.x},${p.y}`)
        .join(" "),
      class: "pointer-events-none fill-primary/10 stroke-primary [stroke-width:2px]",
      "data-held": "",
    });
  if (over.cross) {
    const { x, y } = over.cross;
    add("path", {
      d: `M${x - 9} ${y}H${x + 9}M${x} ${y - 9}V${y + 9}`,
      class: "pointer-events-none fill-none stroke-primary [stroke-width:2px]",
      "data-cross": "",
    });
  }
  /** A round or square knob, and what of it a finger or a pointer hits. */
  const knob = (id: string, p: Point, round: boolean, picked = false) => {
    const look = `pointer-events-none stroke-primary ${picked ? "fill-primary" : "fill-white"}`;
    if (round) add("circle", { cx: p.x, cy: p.y, r: 5, class: look });
    else add("rect", { x: p.x - 4, y: p.y - 4, width: 8, height: 8, class: look });
    add("circle", {
      cx: p.x,
      cy: p.y,
      r: reach / 2,
      class: "fill-transparent",
      "data-handle": id,
      style: "cursor:move",
    });
  };
  if (over.grips) {
    for (const { at: own, of } of over.grips) {
      if (!of) continue;
      const [a, b] = [at(m, of.x, of.y), at(m, own.x, own.y)];
      add("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "stroke-primary" });
    }
    // the handles last: they go before the point that they are near to
    for (const { id, at: own, of, picked } of over.grips)
      knob(id, at(m, own.x, own.y), !!of, picked);
    return;
  }
  if (over.ends) {
    const { from, to, bow } = over.ends;
    const [a, b, c] = [from, bow, to].map((p) => at(m, p.x, p.y)) as [Point, Point, Point];
    // what stands beside the selection has a place by it
    add("polyline", {
      points: [a, b, c].map((p) => `${p.x},${p.y}`).join(" "),
      class: "pointer-events-none fill-none stroke-none",
      "data-selected": "",
    });
    if (!over.handles) return;
    if (far(a, c) > reach * 3) knob("bow", b, true);
    knob("from", a, true);
    knob("to", c, true);
    return;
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
