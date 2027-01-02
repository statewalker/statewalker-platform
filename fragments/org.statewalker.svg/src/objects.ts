// An SVG file as the objects of a drawing (org.statewalker.drawing): each shape, text and group with
// its place and its paint, as far as a drawing has words for it. `exact` says whether it shows the
// whole of the file as a browser does.

import { validate } from "@statewalker/core.sdk/schema";
import {
  ArrowProps,
  type FormatHelp,
  type FormatObject,
  type FormatRead,
  InkProps,
  StyleSchema,
  TextProps,
} from "@statewalker/fragment.drawing/api";
import { IDENTITY, type Matrix, readTransform, shift, times } from "./matrix.js";
import { cornersIn, type Piece, piecesOf } from "./outline.js";
import {
  drawnIn,
  isGroup,
  isHidden,
  isLayer,
  isLockedHere,
  keyOf,
  nameOf,
  number,
  pageOf,
  paintOf,
  seenPaint,
} from "./shapes.js";
import { attribute, decode, type Part, readParts } from "./source.js";

/** What is known of a file beside its text. */
export interface Known {
  /** The objects that its drawn elements are, in the order they are written. */
  names: string[];
  /** What was taken out of it, for when it is taken back: with the names in it. */
  gone: { id: string; markup: string; names: string[] }[];
}

export interface Objects extends Omit<FormatRead, "known"> {
  exact: boolean;
  parts: readonly Part[];
  /** The object that each of its elements is; "" for one that is none. */
  names: string[];
  /** Those whose place or size is said in a way that can't be changed here. */
  fixed: ReadonlySet<string>;
}

/** What an element is in a drawing, as JSON, where SVG has no words for it: its looks are in it. */
export const DATA = "data-drawing";
/** The kinds of the drawing that SVG has no words for. */
const OWN = { text: TextProps, arrow: ArrowProps, ink: InkProps };
const PLAIN = ["layer", "group", "rectangle", "ellipse", "path"];
type Said = Pick<FormatObject, "kind" | "props" | "style" | "drawn">;
function saidBy(part: Part): Said | undefined {
  const text = part.name === "g" ? attribute(part, DATA) : undefined;
  if (text === undefined) return undefined;
  try {
    const { kind, props, style, drawn } = JSON.parse(text);
    if (typeof kind !== "string" || PLAIN.includes(kind) || !props || typeof props !== "object")
      return undefined;
    // whoever wrote the file may have written anything
    const own = Object.hasOwn(OWN, kind) ? OWN[kind as keyof typeof OWN] : undefined;
    if (own && validate(own, props).length) return undefined;
    if (style !== undefined && validate(StyleSchema, style).length) return undefined;
    return { kind, props, ...(style && { style }), ...(Array.isArray(drawn) && { drawn }) };
  } catch {
    return undefined;
  }
}

/** Elements that are not drawn, or say nothing of how the others are. */
const SILENT = new Set(["title", "desc", "metadata", "defs", "namedview", "tspan", "svg", "g"]);
const SHOWN = new Set(["a", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path"]);
/** What changes how an element looks, and a drawing doesn't know. */
const BEYOND = ["filter", "mask", "clip-path", "marker-start", "marker-mid", "marker-end"];
const FAMILIES = /sans-serif|system-ui|geist|inter|arial|helvetica/i;

export const offsetOf = (part: Part, size: { w: number; h: number }, shiftBy = 0): Matrix => {
  const n = (name: string) => number(part, name) ?? 0;
  switch (part.name) {
    case "circle":
    case "ellipse":
      return shift(n("cx") - size.w / 2, n("cy") - size.h / 2);
    case "text":
      return shift(textPlace(part).x - shiftBy, textPlace(part).y - size.h);
    case "rect":
    case "image":
    case "use":
    case "foreignObject":
      return shift(n("x"), n("y"));
    default:
      return IDENTITY;
  }
};

/** Where a text starts: itself, or its first line. */
function textPlace(part: Part): { x: number; y: number } {
  const [line] = part.children.filter((c) => c.name === "tspan");
  const said = (name: string) =>
    attribute(part, name) === undefined && line ? number(line, name) : number(part, name);
  return { x: said("x") ?? 0, y: said("y") ?? 0 };
}
export const anchorOf = (part: Part): number =>
  ({ middle: 0.5, end: 1 })[seenPaint(part, "text-anchor") ?? ""] ?? 0;

/** The words of a text, each of its lines apart. */
function wordsOf(text: string, part: Part): string {
  const clean = (raw: string) =>
    decode(raw.replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
  const lines = part.children.filter(
    (c) => c.name === "tspan" && (attribute(c, "x") ?? attribute(c, "dy") ?? attribute(c, "y")),
  );
  if (lines.length)
    return lines.map((line) => clean(line.inside ? text.slice(...line.inside) : "")).join("\n");
  return clean(part.inside ? text.slice(...part.inside) : "");
}

/** How high the middle of a line is over where its letters stand, for a size of 1. */
const RISE = 0.35;
/** From the top of a text to where the letters of its first line stand. */
export const upTo = (size: number, lead = LEAD): number => (size * lead) / 2 + size * RISE;
export const LEAD = 1.3;

const size = (said: string | undefined, otherwise: number): number => {
  const n = Number.parseFloat(said ?? "");
  return Number.isFinite(n) && n >= 0 ? n : otherwise;
};

/** Whether two pieces lie in each other the same way round: what is between them is filled then,
 * and is a hole in a drawing. */
function overlaid(pieces: readonly Piece[]): boolean {
  const all = pieces.map(({ points }) => {
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    let around = 0;
    for (const [i, a] of points.entries()) {
      const b = points[(i + 1) % points.length] as { x: number; y: number };
      around += a.x * b.y - b.x * a.y;
    }
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
    return { box, way: Math.sign(around) };
  });
  return all.some((a, i) =>
    all
      .slice(i + 1, i + 200)
      .some(
        (b) =>
          a.way === b.way &&
          a.box[0] < b.box[2] &&
          b.box[0] < a.box[2] &&
          a.box[1] < b.box[3] &&
          b.box[1] < a.box[3],
      ),
  );
}

/** What is larger, or deeper, would keep everybody else waiting. */
const LARGEST = 10_000_000;
const DEEPEST = 200;

export function readObjects(
  text: string,
  help: FormatHelp,
  known: Partial<Known> = {},
): Objects | { line: number; reason: string } {
  if (text.length > LARGEST)
    return { line: 1, reason: `larger than ${LARGEST / 1_000_000} million characters` };
  const parts = readParts(text);
  const root = parts?.[0];
  if (!parts || root?.name !== "svg") return { line: 1, reason: "no SVG picture" };
  const depths: number[] = [];
  for (const { parent } of parts) {
    const depth = parent ? (depths[parent.n] as number) + 1 : 0;
    if (depth > DEEPEST) return { line: 1, reason: `elements in more than ${DEEPEST} others` };
    depths.push(depth);
  }
  const byId = new Map<string, Part>();
  for (const part of parts) {
    const id = attribute(part, "id");
    if (id && !byId.has(id)) byId.set(id, part);
  }
  let exact = parts.every((p) => SILENT.has(p.name) || SHOWN.has(p.name) || isText(p) || hidden(p));
  const count = (part: Part): number =>
    saidBy(part) ? 0 : drawnIn(part).reduce((sum, child) => sum + 1 + count(child), 0);
  const had = known.names?.length === count(root) ? known.names : undefined;
  let nth = 0;
  const names = parts.map(() => "");
  const fixed = new Set<string>();
  const used = new Set<string>();
  const objects: FormatObject[] = [];
  const not = () => {
    exact = false;
  };

  /** A colour as a drawing takes it; a gradient's first. */
  const colour = (said: string | undefined): string | undefined => {
    if (said === undefined) return undefined;
    if (said === "currentColor") return "#000000";
    if (said === "transparent") return "none";
    const [, id] = /^url\(\s*["']?#([^"')]+)/.exec(said) ?? [];
    if (id === undefined) {
      // of elsewhere nothing is loaded
      if (!/url\s*\(|\\/i.test(said)) return said;
      not();
      return "none";
    }
    not();
    for (let of = byId.get(id), i = 0; of && i < 5; i++) {
      const stop = of.children.find((c) => c.name === "stop");
      if (stop) return paintOf(stop, "stop-color") ?? "#000000";
      of = byId.get((attribute(of, "href") ?? attribute(of, "xlink:href") ?? "").slice(1));
    }
    return "none";
  };
  const styleOf = (part: Part): NonNullable<FormatObject["style"]> => {
    const own = size(paintOf(part, "opacity"), 1);
    if (isGroup(part)) return own === 1 ? {} : { opacity: own };
    const fill = colour(seenPaint(part, "fill")) ?? "#000000";
    const stroke = colour(seenPaint(part, "stroke")) ?? "none";
    const [filled, lined] = ["fill-opacity", "stroke-opacity"].map((name) =>
      size(seenPaint(part, name), 1),
    ) as [number, number];
    const through = fill === "none" ? lined : filled;
    if (fill !== "none" && stroke !== "none" && filled !== lined) not();
    const opacity = Number((own * through).toFixed(4));
    const dash = (seenPaint(part, "stroke-dasharray") ?? "none").split(/[\s,]+/).map(Number);
    return {
      fill,
      ...(stroke !== "none" && { stroke, width: size(seenPaint(part, "stroke-width"), 1) }),
      ...(opacity !== 1 && { opacity: Math.min(1, opacity) }),
      ...(stroke !== "none" && dash.every((n) => n >= 0) && dash.length && { dash }),
    };
  };

  /** How often an id was there already. */
  const copies = new Map<string, number>();
  const visit = (part: Part, parent: string | null, key: string): void => {
    const places = new Map(part.children.map((child, i) => [child, i]));
    for (const child of drawnIn(part)) {
      // as `keyOf` has it, which looks for each among all
      const named = attribute(child, "id");
      const its = named ? `#${named}` : `${key}/${places.get(child)}`;
      const own = its.replace(/^#/, "");
      let id = had?.[nth++] || own;
      for (let i = copies.get(own) ?? 2; used.has(id); i++) {
        id = `${own}~${i}`;
        copies.set(own, i + 1);
      }
      used.add(id);
      names[child.n] = id;
      const transform = readTransform(attribute(child, "transform"));
      const name = nameOf(text, child);
      const said = saidBy(child);
      const { kind, props, drawn, offset, sound } = said
        ? { ...said, drawn: said.drawn, offset: IDENTITY, sound: true }
        : shapeOf(child);
      const m = times(transform ?? IDENTITY, offset);
      const readable = sound && !!transform && m.every(Number.isFinite);
      if (!readable || (BEYOND.some((n) => paintOf(child, n) !== undefined) && !isHidden(child)))
        not();
      if (!readable) fixed.add(id);
      const style = said ? (said.style ?? {}) : styleOf(child);
      if (!said && broad(child, kind, style)) not();
      objects.push({
        id,
        kind,
        parent,
        m: m.every(Number.isFinite) ? m : IDENTITY,
        ...(name && name !== attribute(child, "id") && kind !== "text" && { name }),
        ...((isHidden(child) || paintOf(child, "visibility") === "hidden") && { hidden: true }),
        // what can't be read can't be written again
        ...((isLockedHere(child) || !readable) && { locked: true }),
        ...(Object.keys(style).length && { style }),
        props,
        ...(drawn && { drawn }),
      });
      if (isGroup(child) && !said) visit(child, id, its);
    }
  };

  /** A wide line has round corners and ends in a drawing. */
  const broad = (part: Part, kind: string, { stroke, width = 1 }: NonNullable<Said["style"]>) =>
    !!stroke &&
    width > 3 &&
    (kind === "rectangle" || kind === "path") &&
    seenPaint(part, "stroke-linejoin") !== "round";

  type Shaped = Pick<FormatObject, "kind" | "props" | "drawn"> & {
    offset: Matrix;
    /** All its numbers are plain ones. */
    sound: boolean;
  };
  const shapeOf = (part: Part): Shaped => {
    const all = (...names: string[]) => names.every((name) => number(part, name) !== undefined);
    const n = (name: string) => Math.max(0, number(part, name) ?? 0);
    const path = (pieces: Piece[]): Shaped =>
      pieces.length
        ? { kind: "path", props: { pieces }, offset: IDENTITY, sound: true }
        : { kind: "group", props: {}, offset: IDENTITY, sound: false };
    switch (part.name) {
      case "rect": {
        const [w, h] = [n("width"), n("height")];
        const [rx, ry] = [attribute(part, "rx"), attribute(part, "ry")];
        if (rx !== undefined && ry !== undefined && n("rx") !== n("ry")) not();
        const r = n(rx === undefined ? "ry" : "rx");
        return {
          kind: "rectangle",
          props: { w, h, ...(r && { r }) },
          offset: offsetOf(part, { w, h }),
          sound: all("x", "y", "width", "height", "rx", "ry"),
        };
      }
      case "circle":
      case "ellipse": {
        const [rx, ry] = part.name === "circle" ? [n("r"), n("r")] : [n("rx"), n("ry")];
        const props = { w: 2 * rx, h: 2 * ry };
        return {
          kind: "ellipse",
          props,
          offset: offsetOf(part, props),
          sound: all("cx", "cy", "r", "rx", "ry"),
        };
      }
      case "line": {
        const at = (i: 1 | 2) => ({
          x: number(part, `x${i}`) ?? 0,
          y: number(part, `y${i}`) ?? 0,
        });
        return {
          ...path([{ points: [at(1), at(2)] }]),
          sound: all("x1", "y1", "x2", "y2"),
        };
      }
      case "polyline":
      case "polygon":
        return path(cornersIn(attribute(part, "points") ?? "", part.name === "polygon"));
      case "path": {
        const pieces = piecesOf(attribute(part, "d") ?? "");
        const filled = seenPaint(part, "fill") !== "none";
        if (filled && seenPaint(part, "fill-rule") !== "evenodd" && overlaid(pieces)) not();
        return path(pieces);
      }
      case "text": {
        const font = seenPaint(part, "font-family") ?? "";
        const bold = seenPaint(part, "font-weight") ?? "";
        const letters = size(seenPaint(part, "font-size"), 16) || 16;
        const words = wordsOf(text, part);
        const weight = bold === "bold" || Number(bold) >= 500 ? 600 : undefined;
        if (!FAMILIES.test(font) || (part.children.length && !words.includes("\n"))) not();
        if (seenPaint(part, "dominant-baseline") || seenPaint(part, "font-style")) not();
        const steps = part.children
          .slice(1)
          .map((c) => attribute(c, "dy"))
          .map((dy) => (dy?.endsWith("em") ? Number.parseFloat(dy) * letters : Number(dy)));
        const step = steps.find((dy) => dy > 0);
        const lead = step === undefined ? undefined : Number((step / letters).toFixed(3));
        const anchor = anchorOf(part);
        const wide = Math.max(
          0,
          ...words.split("\n").map((line) => help.widthOf(line, letters, weight)),
        );
        return {
          kind: "text",
          props: {
            text: words,
            size: letters,
            ...(weight && { weight }),
            ...(anchor && { align: anchor === 1 ? "right" : "center" }),
            ...(lead && { lead: Math.min(5, Math.max(0.5, lead)) }),
          },
          offset: offsetOf(part, { w: 0, h: upTo(letters, lead) }, wide * anchor),
          sound: !!words,
        };
      }
      default:
        if (isGroup(part)) {
          const inner = part.name === "svg";
          if (inner || part.name === "switch") not();
          return {
            kind: isLayer(part) ? "layer" : "group",
            props: {},
            offset: inner ? shift(number(part, "x") ?? 0, number(part, "y") ?? 0) : IDENTITY,
            sound: !inner,
          };
        }
        // a picture, or what is drawn elsewhere: a frame stands for it
        not();
        return {
          kind: part.name,
          props: {},
          drawn: [
            {
              kind: "rectangle",
              style: { fill: "#f3f4f6", stroke: "#9ca3af", width: 1, dash: [4, 4] },
              props: { w: n("width") || 40, h: n("height") || 40 },
            },
          ],
          offset: offsetOf(part, { w: 0, h: 0 }),
          sound: all("x", "y"),
        };
    }
  };
  visit(root, null, keyOf(root));
  const { x, y, width: w, height: h } = pageOf(root);
  return { objects, names, fixed, page: { x, y, w, h }, exact, parts };
}

const isText = (part: Part): boolean => part.name === "text";
/** What is in an element that is never drawn itself. */
const hidden = (part: Part): boolean => {
  for (let p = part.parent; p; p = p.parent)
    if (p.name === "defs" || p.name === "metadata") return true;
  return false;
};

/** Whether a drawing shows `text` as a browser does. */
export function isExact(text: string): boolean {
  if (!text.trim()) return true;
  const read = readObjects(text, { widthOf: () => 0 });
  return "exact" in read && read.exact;
}
