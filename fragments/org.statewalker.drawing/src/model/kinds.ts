// The kinds of objects. Each says its outline as a path; who draws it, finds it or writes it as
// another format needs nothing else.

import { type Schema, validate } from "@statewalker/core.sdk/schema";
import { getArrow, getBoxToBoxArrow } from "perfect-arrows";
import {
  ArrowProps,
  EllipseProps,
  HolderProps,
  InkProps,
  PathProps,
  RectangleProps,
  StyleSchema,
  TextProps,
} from "../api.js";
import { type Ink, inkPath } from "./ink.js";
import { linesOf, type Weight, weightOf, widthOf } from "./letters.js";
import {
  at,
  type Box,
  boxOf,
  corners,
  inverse,
  isBox,
  type Matrix,
  moved,
  type Point,
  SAME,
  times,
} from "./matrix.js";
import { ellipse, flat, type Op, pieces, polygon, rectangle } from "./outline.js";
import type { Node, Scene } from "./scene.js";

/** What of an object is drawn: a path, filled and lined as its style says; `head` is filled with the
 * colour of the line. */
export interface Drawn {
  ops: Op[];
  head?: Op[];
}
export interface Lines {
  lines: string[];
  size: number;
  weight: Weight;
  /** From one line to the next. */
  height: number;
  align: "left" | "center" | "right";
  width: number;
}
export interface Kind {
  title: string;
  /** What its `props` are. */
  props: Schema;
  draw(node: Node, scene: Scene): Drawn;
  text?(node: Node): Lines;
  /** Its own box; the one of its outline when absent. */
  box?(node: Node): Box;
  /** A new box as values of its own, so that its line keeps its width; else it is scaled. */
  fit?(node: Node, to: Box): Partial<Node>;
  /** The line alone is drawn. */
  open?: boolean;
  /** Its outline is filled, with the colour of its line, where it goes around at all. */
  ink?: boolean;
  /** Its outline is one that never crosses itself. */
  simple?: boolean;
  /** The objects it follows, by what of its `props` names them. */
  follows?(node: Node): string[];
  /** Others are in it. */
  holds?: boolean;
}

const nothing = (): Drawn => ({ ops: [] });
const sized = (n: Node, b: Box): Partial<Node> => ({
  m: times(n.m, moved(b.x, b.y)),
  props: { ...n.props, w: b.w, h: b.h },
});
const wide = ({ props: { w, h } }: Node): Box => ({ x: 0, y: 0, w, h });

/** Lines are broken once for each text: an object that changes is another object. */
const broken = new WeakMap<object, Lines>();
function textOf({ props }: Node): Lines {
  let its = broken.get(props);
  if (!its) {
    const { text = "", size = 16, w, align = "left", lead = 1.3 } = props;
    const weight = weightOf(props.weight);
    const lines =
      w === undefined ? String(text).split("\n") : linesOf(String(text), size, weight, w);
    // as wide as its longest line, and never of no size: it could not be taken then
    const width = w ?? Math.max(size / 2, ...lines.map((line) => widthOf(line, size, weight)));
    its = { lines, size, weight, height: size * lead, align, width };
    broken.set(props, its);
  }
  return its;
}

/** The outline of ink is worked out once too. */
const inked = new WeakMap<object, Op[]>();
function inkOps({ props }: Node): Op[] {
  let its = inked.get(props);
  if (!its) {
    its = inkPath(props as Ink);
    inked.set(props, its);
  }
  return its;
}

interface End {
  node?: string;
  x?: number;
  y?: number;
}
/** The arrows being worked out: one may follow another that follows it, or the group it is in. */
const working = new Set<string>();
/** One follows another, and that one another, so far. */
const FAR = 100;
/** Where something is that an arrow follows: worked out once until the drawing changes, as each of a
 * chain of arrows asks for the one before it twice. */
function placeOf(id: string | undefined, scene: Scene): Box | undefined {
  const node = scene.get(id);
  if (!node || working.size > FAR) return undefined;
  if (!scene.boxes.has(node.id)) scene.boxes.set(node.id, boundsOf(node, scene));
  return scene.boxes.get(node.id);
}
type Look = Parameters<typeof getArrow>[4];
function arrowOf(a: Box, b: Box, look: Look): number[] {
  if (a.w || b.w)
    try {
      return getBoxToBoxArrow(a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h, look);
    } catch {
      // for some boxes it finds no place on their edges, and throws: then from middle to middle
    }
  return getArrow(a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2, look);
}
/** An arrow's way in its own coordinates: from, by, to, and its angle at the end. */
function wayOf(n: Node, scene: Scene): { from: Point; by: Point; to: Point; angle: number } {
  const back = inverse(scene.world(scene.get(n.parent)));
  const end = ({ node, x = 0, y = 0 }: End = {}): Box => {
    const box = placeOf(node, scene);
    return box ? boxOf(corners(back, box)) : { ...at(n.m, x, y), w: 0, h: 0 };
  };
  const first = !working.has(n.id);
  working.add(n.id);
  let ends: [Box, Box];
  try {
    ends = [end(n.props.from), end(n.props.to)];
  } finally {
    if (first) working.delete(n.id);
  }
  const [a, b] = ends;
  const look = {
    bow: n.props.bow ?? 0.15,
    // two beside each other have a straight arrow until somebody bends it
    straights: n.props.bow === undefined,
    stretch: 0.08,
    stretchMax: 300,
    padStart: 6,
    padEnd: 14,
  };
  const [sx, sy, cx, cy, ex, ey, angle] = arrowOf(a, b, look) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const own = inverse(n.m);
  const to = at(own, ex, ey);
  const ahead = at(own, ex + Math.cos(angle), ey + Math.sin(angle));
  return {
    from: at(own, sx, sy),
    by: at(own, cx, cy),
    to,
    angle: Math.atan2(ahead.y - to.y, ahead.x - to.x),
  };
}
/** Where an arrow starts and ends, in its own coordinates, and the middle of its way. */
export function endsOf(n: Node, scene: Scene): { from: Point; to: Point; bow: Point } {
  const { from, by, to } = wayOf(n, scene);
  const middle = (a: number, b: number, c: number) => a / 4 + b / 2 + c / 4;
  return { from, to, bow: { x: middle(from.x, by.x, to.x), y: middle(from.y, by.y, to.y) } };
}

export const KINDS: Readonly<Record<string, Kind>> = {
  layer: { title: "Layer", props: HolderProps, holds: true, draw: nothing },
  group: { title: "Group", props: HolderProps, holds: true, draw: nothing },
  rectangle: {
    title: "Rectangle",
    props: RectangleProps,
    draw: ({ props: { w, h, r } }) => ({ ops: rectangle(w, h, r) }),
    box: wide,
    fit: sized,
    simple: true,
  },
  ellipse: {
    title: "Ellipse",
    props: EllipseProps,
    draw: ({ props: { w, h } }) => ({ ops: ellipse(w, h) }),
    box: wide,
    fit: sized,
    simple: true,
  },
  path: {
    title: "Path",
    props: PathProps,
    draw: (n) => ({ ops: pieces(n.props.pieces ?? []) }),
  },
  text: {
    title: "Text",
    props: TextProps,
    draw: nothing,
    text: textOf,
    box: (n) => {
      const { lines, height, width } = textOf(n);
      return { x: 0, y: 0, w: width, h: lines.length * height };
    },
    fit: (n, b) => ({
      m: times(n.m, moved(b.x, b.y)),
      props: { ...n.props, w: Math.max(1, b.w) },
    }),
  },
  ink: {
    title: "Ink",
    props: InkProps,
    ink: true,
    draw: (n) => ({ ops: inkOps(n) }),
  },
  arrow: {
    title: "Arrow",
    props: ArrowProps,
    open: true,
    follows: (n) => [n.props.from?.node, n.props.to?.node].filter(Boolean),
    draw(n, scene) {
      const { from, by, to, angle } = wayOf(n, scene);
      const long = 5 + (n.style?.width ?? 2) * 2.2;
      const tip = (turn: number, far: number): Point => ({
        x: to.x + Math.cos(angle + turn) * far,
        y: to.y + Math.sin(angle + turn) * far,
      });
      return {
        ops: [
          ["M", from.x, from.y],
          ["Q", by.x, by.y, to.x, to.y],
        ],
        head: polygon([tip(0, long * 0.7), tip(2.5, long), tip(-2.5, long)]),
      };
    },
  },
};
/** What a kind of another fragment may be drawn with. */
const PARTS = ["rectangle", "ellipse", "path", "text"];
const looks = new WeakMap<object, readonly Node[]>();
/** What an object of another fragment's kind looks like, as objects that lie in it; undefined for
 * one of ours. What a file says of it that can't be drawn is left out. */
export function lookOf(node: Node): readonly Node[] | undefined {
  if (!Array.isArray(node.drawn) || Object.hasOwn(KINDS, node.kind)) return undefined;
  let its = looks.get(node);
  if (!its) {
    its = node.drawn.flatMap((part): Node[] => {
      const { kind, m = SAME, style, props } = part ?? {};
      const sound =
        Array.isArray(m) &&
        PARTS.includes(kind) &&
        !validate((KINDS[kind] as Kind).props, props).length &&
        (!style || !validate(StyleSchema, style).length) &&
        m.length === 6 &&
        m.every(Number.isFinite);
      if (!sound) return [];
      return [{ id: node.id, kind, parent: node.id, order: "", m, ...(style && { style }), props }];
    });
    looks.set(node, its);
  }
  return its;
}
/** A kind that nothing here knows: its objects stay in the file, and what of them is drawn is what
 * their line says (`lookOf`). */
const UNKNOWN: Kind = { title: "Object", props: HolderProps, draw: nothing };
export const kindOf = (node: Node): Kind =>
  Object.hasOwn(KINDS, node.kind) ? (KINDS[node.kind] as Kind) : UNKNOWN;

/** Whether others are drawn to it and hold on to it: not to a line, nor to what was written. */
export const isShape = (node: Node): boolean => !kindOf(node).follows && !kindOf(node).ink;

/** The box of a node in its own coordinates; of a group, all that is in it. */
export function ownBox(n: Node, scene: Scene): Box | undefined {
  const kind = kindOf(n);
  if (kind.holds) {
    const all = scene.children(n.id).flatMap((child) => {
      const box = ownBox(child, scene);
      return box ? corners(child.m, box) : [];
    });
    return all.length ? boxOf(all) : undefined;
  }
  const parts = lookOf(n);
  if (parts) {
    const all = parts.flatMap((part) => {
      const box = ownBox(part, scene);
      return box ? corners(part.m, box) : [];
    });
    return all.length ? boxOf(all) : undefined;
  }
  if (working.has(n.id)) return undefined;
  // one of no numbers would spoil every index it is in
  const box = kind.box?.(n) ?? boxOf(flat(kind.draw(n, scene).ops, 8).flat());
  return isBox(box) ? box : undefined;
}
/** The same in the coordinates of the drawing, or in those of `m`. */
export function boundsOf(n: Node, scene: Scene, m: Matrix = scene.world(n)): Box | undefined {
  const box = ownBox(n, scene);
  const its = box && boxOf(corners(m, box));
  return isBox(its) ? its : undefined;
}
