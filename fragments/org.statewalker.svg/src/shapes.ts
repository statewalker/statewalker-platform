// What of an SVG file is drawn: its shapes, groups and layers, how each is moved, sized and
// painted, as changes of its attributes.

import {
  type Matrix,
  type Point,
  readTransform,
  shift,
  through,
  times,
  writeTransform,
  written,
} from "./matrix.js";
import { attribute, type Changes, decode, encode, type Part } from "./source.js";

const GROUPS = new Set(["g", "a", "svg", "switch"]);
const SHAPES = new Set([
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
  "text",
  "image",
  "use",
  "foreignObject",
]);
const isDrawn = ({ name }: Part) => GROUPS.has(name) || SHAPES.has(name);
export const isGroup = ({ name }: Part): boolean => GROUPS.has(name);

/** What `part` holds that is drawn, from the bottom to the top. */
export const drawnIn = (part: Part): Part[] => (isGroup(part) ? part.children.filter(isDrawn) : []);

/** A layer, as Inkscape writes one: a click goes through it, to what is on it. */
export const isLayer = (part: Part): boolean =>
  part.name === "g" &&
  (attribute(part, "inkscape:groupmode") === "layer" || attribute(part, "data-layer") === "true");

/** The declarations of a `style`, in their order. */
const styleOf = (part: Part): [name: string, value: string][] =>
  (
    (attribute(part, "style") ?? "")
      // not within a url(data:…;…)
      .match(/(?:[^;(]|\([^)]*(?:\)|$))+/g) ?? []
  )
    .map((one) => one.split(/:(.*)/s).map((x) => x?.trim() ?? ""))
    .filter(([name]) => name)
    .map(([name = "", value = ""]) => [name, value]);

/** How `part` is painted in its own words: what its `style` says, else its attribute. */
export const paintOf = (part: Part, name: string): string | undefined =>
  styleOf(part).find(([n]) => n === name)?.[1] ?? attribute(part, name);

/** The same, else what it is painted as by what it is in. */
export function seenPaint(part: Part, name: string): string | undefined {
  for (let p: Part | undefined = part; p; p = p.parent) {
    const own = paintOf(p, name);
    if (own !== undefined && own !== "inherit") return own;
  }
  return undefined;
}

/** A value as a `style` takes it: a size without a unit is none there. */
export const inStyle = (name: string, value: string): string =>
  name === "font-size" && Number.isFinite(Number(value)) ? `${value}px` : value;

/** Paints `part`, where it says it already; undefined takes it back. Its `style` says it when a rule
 * of the file's own sheet would win over an attribute (`overruled`). */
export const painted = (
  part: Part,
  name: string,
  value: string | undefined,
  overruled = false,
): Changes => paintedAll(part, { [name]: value }, overruled);
export function paintedAll(part: Part, values: Changes, overruled = false): Changes {
  const style = styleOf(part);
  const own = new Set(style.map(([name]) => name));
  const beside: Record<string, string | undefined> = {};
  const added: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    if (own.has(name)) continue;
    if (overruled && value !== undefined) added.push(`${name}:${inStyle(name, value)}`);
    else beside[name] = value;
  }
  if (!added.length && !Object.keys(values).some((name) => own.has(name))) return beside;
  const rest = style.flatMap(([name, was]) => {
    if (!(name in values)) return [`${name}:${was}`];
    const value = values[name];
    return value === undefined ? [] : [`${name}:${inStyle(name, value)}`];
  });
  return { ...beside, style: [...rest, ...added].join(";") || undefined };
}

export const isHidden = (part: Part): boolean => paintOf(part, "display") === "none";
export const hide = (part: Part, on: boolean): Changes =>
  painted(part, "display", on ? "none" : undefined);

const LOCKS = ["sodipodi:insensitive", "data-locked"];
const lockedHere = (part: Part) => LOCKS.some((name) => attribute(part, name) === "true");
export const isLockedHere = lockedHere;
/** Whether it, or what it is in, can't be changed by hand. */
export const isLocked = (part: Part): boolean =>
  lockedHere(part) || (!!part.parent && isLocked(part.parent));
/** As Inkscape writes it, in a file that is Inkscape's. */
export function lock(part: Part, on: boolean): Changes {
  let root = part;
  while (root.parent) root = root.parent;
  const own = attribute(root, "xmlns:sodipodi") ? LOCKS[0] : LOCKS[1];
  return on ? { [own as string]: "true" } : Object.fromEntries(LOCKS.map((n) => [n, undefined]));
}

/** What `part` is called: a name somebody gave it, its words, its `id`; undefined without any. */
export function nameOf(text: string, part: Part): string | undefined {
  const words = (p: Part | undefined) =>
    p?.inside &&
    decode(text.slice(...p.inside).replace(/<[^>]*>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
  return (
    attribute(part, "inkscape:label") ||
    attribute(part, "data-name") ||
    words(part.children.find((c) => c.name === "title")) ||
    (part.name === "text" && words(part)) ||
    attribute(part, "id") ||
    undefined
  );
}

/** The words of a text that are all of one kind, which can be typed anew; undefined for others. */
export const plainWords = (text: string, part: Part): string | undefined =>
  part.name === "text" && !part.children.length
    ? decode(part.inside ? text.slice(...part.inside) : "").trim()
    : undefined;

/** What a part is known by while the drawing changes: its `id`, else its place. */
export function keyOf(part: Part): string {
  const id = attribute(part, "id");
  if (id) return `#${id}`;
  const at = part.parent?.children.indexOf(part) ?? 0;
  return part.parent ? `${keyOf(part.parent)}/${at}` : "/";
}

// ── places and sizes ────────────────────────────────────────────────────────────────────────

/** A box in the coordinates of what the part is in. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box round `points`. */
export function around(points: readonly Point[]): Box {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
export const cornersOf = ({ x, y, width, height }: Box): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

const LONGEST = 100;
/** A number in the drawing's own units, 0 when nothing is said; undefined for any other. */
export const number = (part: Part, name: string): number | undefined => {
  const text = attribute(part, name);
  if (text === undefined) return 0;
  // one longer than that is no number, and would take long to look at
  if (text.length > LONGEST) return undefined;
  const n = /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(px)?\s*$/i.test(text)
    ? Number.parseFloat(text)
    : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};
const PLACES: Record<string, readonly [x: string, y: string][]> = {
  rect: [["x", "y"]],
  image: [["x", "y"]],
  use: [["x", "y"]],
  foreignObject: [["x", "y"]],
  text: [["x", "y"]],
  circle: [["cx", "cy"]],
  ellipse: [["cx", "cy"]],
  line: [
    ["x1", "y1"],
    ["x2", "y2"],
  ],
};

/** The places of `part` as numbers, where it says them in its own attributes, with no transform. */
function ownPlaces(part: Part): { names: readonly [string, string]; at: Point }[] | undefined {
  if (attribute(part, "transform")) return undefined;
  // the lines of a text stand by themselves
  if (part.name === "text" && part.children.some((c) => attribute(c, "x") ?? attribute(c, "y")))
    return undefined;
  const places = (PLACES[part.name] ?? []).map((names) => ({
    names,
    x: number(part, names[0]),
    y: number(part, names[1]),
  }));
  if (!places.length) return undefined;
  const known = places.flatMap(({ names, x, y }) =>
    x === undefined || y === undefined ? [] : [{ names, at: { x, y } }],
  );
  return known.length === places.length ? known : undefined;
}

/** `part` carried through `m`, in the coordinates of what it is in; undefined where its transform
 * can't be read. */
function carried(part: Part, m: Matrix): Changes | undefined {
  const own = readTransform(attribute(part, "transform"));
  return own && { transform: writeTransform(times(m, own)) };
}

export function moved(part: Part, dx: number, dy: number): Changes | undefined {
  const places = ownPlaces(part);
  if (!places) return carried(part, shift(dx, dy));
  return Object.fromEntries(
    places.flatMap(({ names, at }) => [
      [names[0], written(at.x + dx)],
      [names[1], written(at.y + dy)],
    ]),
  );
}

/** What takes the box `from` to the box `to`. */
export function fitted(from: Box, to: Box): Matrix {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  return [sx, 0, 0, sy, to.x - from.x * sx, to.y - from.y * sy];
}

/** `part`, whose box is `from`, made to fill `to`. A line's width and a corner's stay where the
 * part says its size itself; anything else is scaled whole. */
export function sized(part: Part, from: Box, to: Box): Changes | undefined {
  const places = ownPlaces(part);
  const middle = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const has = (...names: string[]) =>
    names.every((n) => attribute(part, n) !== undefined && number(part, n) !== undefined);
  if (places && part.name === "line") {
    const m = fitted(from, to);
    return Object.fromEntries(
      places.flatMap(({ names, at }) => {
        const { x, y } = through(m, at);
        return [
          [names[0], written(x)],
          [names[1], written(y)],
        ];
      }),
    );
  }
  if (places && (part.name === "rect" || part.name === "image") && has("width", "height"))
    return {
      x: written(to.x),
      y: written(to.y),
      width: written(to.width),
      height: written(to.height),
    };
  if (places && part.name === "ellipse" && has("rx", "ry"))
    return {
      cx: written(middle.x),
      cy: written(middle.y),
      rx: written(to.width / 2),
      ry: written(to.height / 2),
    };
  return carried(part, fitted(from, to));
}

// ── new ones ────────────────────────────────────────────────────────────────────────────────

/** The page of a drawing: its own coordinates, and its size on the screen at 100%. */
export interface Page extends Box {
  shownWidth: number;
  shownHeight: number;
}
/** What a file without a size is drawn as, by every browser. */
const UNSIZED = { width: 300, height: 150 };

const UNITS: Record<string, number> = {
  px: 1,
  "": 1,
  pt: 96 / 72,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
};
const length = (text: string | undefined): number | undefined => {
  const [, n, unit = ""] =
    /^\s*([\d.]+(?:e[-+]?\d+)?)\s*([a-z]*)\s*$/i.exec((text ?? "").slice(0, LONGEST)) ?? [];
  const by = UNITS[unit.toLowerCase()];
  return n && by && Number(n) > 0 ? Number(n) * by : undefined;
};

export function pageOf(root: Part): Page {
  const [x, y, w, h] = (attribute(root, "viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const box =
    w && h && [x, y, w, h].every(Number.isFinite) ? { x, y, width: w, height: h } : undefined;
  const [width, height] = [length(attribute(root, "width")), length(attribute(root, "height"))];
  const shownWidth = width ?? (box && height ? (height * box.width) / box.height : box?.width);
  const shownHeight =
    height ?? (box && shownWidth ? (shownWidth * box.height) / box.width : undefined);
  const shown = {
    shownWidth: shownWidth ?? UNSIZED.width,
    shownHeight: shownHeight ?? UNSIZED.height,
  };
  return {
    ...((box as Box | undefined) ?? {
      x: 0,
      y: 0,
      width: shown.shownWidth,
      height: shown.shownHeight,
    }),
    ...shown,
  };
}

/** An empty drawing, for a file with nothing in it yet. */
export const EMPTY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
</svg>
`;

export type NewShape = "rectangle" | "ellipse" | "line";
export interface Paint {
  fill: string;
  stroke: string;
  width: string;
}

/** The markup of a shape drawn from one point to another; `prefix` is that of the file's elements. */
export function shapeBetween(
  kind: NewShape,
  from: Point,
  to: Point,
  given: Paint,
  prefix = "",
): string {
  // a color is whatever somebody typed
  const paint = {
    fill: encode(given.fill),
    stroke: encode(given.stroke),
    width: encode(given.width),
  };
  const { x, y, width, height } = around([from, to]);
  const at = (values: Record<string, number>) =>
    Object.entries(values)
      .map(([name, n]) => `${name}="${written(n)}"`)
      .join(" ");
  const outline =
    paint.stroke === "none" ? "" : ` stroke="${paint.stroke}" stroke-width="${paint.width}"`;
  if (kind === "line") {
    const stroke = paint.stroke === "none" ? "#333333" : paint.stroke;
    return `<${prefix}line ${at({ x1: from.x, y1: from.y, x2: to.x, y2: to.y })} stroke="${stroke}" stroke-width="${paint.width}"/>`;
  }
  const place =
    kind === "rectangle"
      ? `rect ${at({ x, y, width, height })}`
      : `ellipse ${at({ cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 })}`;
  return `<${prefix}${place} fill="${paint.fill}"${outline}/>`;
}
