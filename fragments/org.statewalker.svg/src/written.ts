// The objects of a drawing, written into the SVG file they were read from: what differs, and
// nothing else. What the drawing doesn't know of an element stays; what was taken out and comes back
// is as it was.

import type { FormatDraft, FormatObject } from "@statewalker/fragment.drawing/api";
import { type Matrix, shift, times, writeTransform, written } from "./matrix.js";
import {
  anchorOf,
  DATA,
  type Known,
  LEAD,
  type Objects,
  offsetOf,
  readObjects,
  upTo,
} from "./objects.js";
import { type Piece, pathOf } from "./outline.js";
import { drawnIn, lock, number, paintedAll, seenPaint } from "./shapes.js";
import {
  applied,
  attribute,
  attributeEdits,
  type Changes,
  type Edit,
  encode,
  indentAt,
  type Part,
  withChild,
  withLine,
} from "./source.js";

/** So much of what was taken out is kept, in letters. */
const KEPT = 500_000;
const PLAIN = new Set(["layer", "group", "rectangle", "ellipse", "path", "text"]);
/** Whether SVG has words for it. */
const isPlain = ({ kind, props }: FormatObject) =>
  PLAIN.has(kind) && !(kind === "text" && props.w !== undefined);
/** An id that is a name too, and not a place or a copy's (`readObjects`). */
const isName = (id: string) => /^[^\s/~]+$/.test(id);

// biome-ignore lint/suspicious/noControlCharactersInRegex: what no XML may hold
const NEVER = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const words = (text: string) => encode(text.replace(NEVER, ""));

const attributes = (values: Changes) =>
  Object.entries(values)
    .flatMap(([name, value]) => (value === undefined ? [] : [` ${name}="${words(value)}"`]))
    .join("");

/** The lines of a text, one under the other when there are more. */
function linesOf({ props }: FormatObject, x: string, prefix: string): string {
  const lines = String(props.text ?? "").split("\n");
  if (lines.length === 1) return words(lines[0] as string);
  const by = written(Number(props.size ?? 16) * Number(props.lead ?? LEAD));
  return lines
    .map((line, i) => {
      // one without letters would take no place
      const inner = line.trim() ? words(line) : "&#160;";
      return `<${prefix}tspan x="${x}" dy="${i ? by : 0}">${inner}</${prefix}tspan>`;
    })
    .join("");
}

const dataOf = ({ kind, props, style, drawn }: FormatObject) =>
  JSON.stringify({ kind, props, style, drawn });

/** An object that the file doesn't have: what makes it that kind; the rest is written as a change. */
function fresh(object: FormatObject, prefix: string, draft: FormatDraft): string {
  const { id, kind, props } = object;
  const own = isName(id) ? { id } : {};
  const tag = (name: string, values: Changes, inner?: string) => {
    const head = `<${prefix}${name}${attributes({ ...own, ...values })}`;
    return inner === undefined ? `${head}/>` : `${head}>${inner}</${prefix}${name}>`;
  };
  const round = { "stroke-linejoin": "round", "stroke-linecap": "round" };
  if (!isPlain(object)) {
    const inner = draft.markup(id);
    return `<${prefix}g${attributes({ ...own, ...(prefix && { xmlns: "http://www.w3.org/2000/svg" }), [DATA]: dataOf(object) })}>${inner}</${prefix}g>`;
  }
  switch (kind) {
    case "rectangle":
      return tag("rect", { ...round });
    case "ellipse":
      return tag("ellipse", {});
    case "path": {
      const many = (props.pieces as Piece[]).length > 1;
      return tag("path", {
        d: pathOf(props.pieces as Piece[]),
        ...(many && { "fill-rule": "evenodd" }),
        ...round,
      });
    }
    case "text":
      return tag(
        "text",
        { x: "0", y: "0", "font-family": "Geist, system-ui, sans-serif" },
        linesOf(object, "0", prefix),
      );
    default:
      return tag("g", {});
  }
}

const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;
const sameMatrix = (a: Matrix, b: Matrix) => a.every((v, i) => near(v, b[i] as number, 1e-9));
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The file while it is changed. */
class File {
  text: string;
  names: string[];
  gone: Known["gone"];
  its: Objects;
  /** Of each of its objects, by its id. */
  byId = new Map<string, Part>();

  constructor(
    text: string,
    known: Partial<Known>,
    readonly draft: FormatDraft,
  ) {
    this.text = text;
    this.gone = [...(known.gone ?? [])];
    this.names = known.names ?? [];
    this.its = this.read();
  }
  /** Its text was changed, and holds the same objects in the same order as `names` says. */
  read(): Objects {
    const its = readObjects(this.text, this.draft, { names: this.names.filter(Boolean) });
    if (!("parts" in its)) throw new Error("The SVG file can't be read any more");
    this.its = its;
    this.names = its.names;
    this.byId = new Map(
      its.parts.flatMap((part) => {
        const id = its.names[part.n];
        return id ? [[id, part] as const] : [];
      }),
    );
    return its;
  }
  get root(): Part {
    return this.its.parts[0] as Part;
  }
  get prefix(): string {
    return /^<([^\s:/>]+:)?/.exec(this.text.slice(this.root.at[0]))?.[1] ?? "";
  }
  /** The names in `part`, its own first. */
  #namesIn(part: Part): string[] {
    let last = part;
    for (let child = last.children.at(-1); child; child = last.children.at(-1)) last = child;
    return this.names.slice(part.n, last.n + 1);
  }

  /** Takes `parts` out, each with its line; answers them as they were written. */
  take(parts: readonly Part[]): { markup: string; names: string[] }[] {
    const all = parts.map((part) => ({
      part,
      markup: this.text.slice(...part.at),
      names: this.#namesIn(part),
    }));
    this.text = applied(
      this.text,
      parts.map((part) => ({ at: withLine(this.text, part), to: "" })),
    );
    for (const { part, names } of [...all].sort((a, b) => b.part.n - a.part.n))
      this.names.splice(part.n, names.length);
    this.read();
    return all;
  }

  /** Puts `all` into `into`, right over `below`; under all that is drawn there without one. */
  put(
    into: Part,
    below: Part | undefined,
    all: readonly { markup: string; names: string[] }[],
  ): void {
    const { text } = this;
    const [first] = drawnIn(into);
    const beside = below ?? first;
    const indent = beside ? indentAt(text, beside.at[0]) : indentAt(text, into.at[0]);
    const line = indent === undefined ? "" : `\n${indent}${beside ? "" : "  "}`;
    const markup = all.map((one) => one.markup).join(line);
    let n: number;
    if (below) {
      const at = below.at[1];
      this.text = text.slice(0, at) + line + markup + text.slice(at);
      n = below.n + this.#namesIn(below).length;
    } else if (first) {
      const [at] = first.at;
      this.text = text.slice(0, at) + markup + line + text.slice(at);
      n = first.n;
    } else {
      this.text = withChild(text, into, markup).text;
      n = into.n + this.#namesIn(into).length;
    }
    this.names.splice(n, 0, ...all.flatMap((one) => one.names));
    this.read();
  }

  known(): string {
    let room = KEPT;
    const gone = this.gone.filter(({ markup }) => {
      room -= markup.length;
      return room > 0;
    });
    return JSON.stringify({ names: this.names.filter(Boolean), gone } satisfies Known);
  }
}

/** Those of `places` that can stay where they are, as many as there are. */
function staying(places: readonly number[]): Set<number> {
  const ends: number[] = [];
  const before = places.map(() => -1);
  places.forEach((place, i) => {
    if (place < 0) return;
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((places[ends[middle] as number] as number) < place) low = middle + 1;
      else high = middle;
    }
    before[i] = ends[low - 1] ?? -1;
    ends[low] = i;
  });
  const out = new Set<number>();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i] as number) out.add(i);
  return out;
}

/** Brings what is in the file to where it is in the drawing, and takes out what isn't. */
function arrange(file: File, objects: readonly FormatObject[]): void {
  const inside = new Map<string | null, FormatObject[]>();
  for (const object of objects) {
    const its = inside.get(object.parent) ?? [];
    inside.set(object.parent, its);
    its.push(object);
  }
  const made = (object: FormatObject) => {
    const had = file.gone.find(({ id }) => id === object.id);
    // what was in it may be somewhere else by now
    if (had && !had.names.some((name) => name && file.byId.has(name))) {
      file.gone = file.gone.filter((one) => one !== had);
      return had;
    }
    return { markup: fresh(object, file.prefix, file.draft), names: [object.id] };
  };
  const now = new Set(objects.map(({ id }) => id));
  for (const [parent, wanted] of inside) {
    const holder = () => (parent === null ? file.root : (file.byId.get(parent) as Part));
    const places = new Map(
      drawnIn(holder()).map((part, i) => [file.names[part.n] as string, i] as const),
    );
    const stays = staying(wanted.map(({ id }) => places.get(id) ?? -1));
    for (let i = 0; i < wanted.length; ) {
      if (stays.has(i)) {
        i++;
        continue;
      }
      let end = i + 1;
      while (end < wanted.length && !stays.has(end)) end++;
      const run = wanted.slice(i, end);
      const parts = run.flatMap(({ id }) => file.byId.get(id) ?? []);
      const taken = new Map(parts.map((part, k) => [part, k]));
      const ids = run.map(({ id }) => taken.get(file.byId.get(id) as Part));
      const cut = parts.length ? file.take(parts) : [];
      const all = run.map((object, k) => cut[ids[k] ?? -1] ?? made(object));
      const below = wanted[i - 1];
      file.put(holder(), below && file.byId.get(below.id), all);
      i = end;
    }
  }
  const over = (part: Part): boolean => {
    const id = file.names[part.n];
    return !!id && !now.has(id);
  };
  const left = [...file.byId.values()].filter(over);
  const inLeft = (part: Part): boolean =>
    !!part.parent && (over(part.parent) || inLeft(part.parent));
  const top = left.filter((part) => !inLeft(part));
  if (!top.length) return;
  const taken = file.take(top);
  file.gone.unshift(
    ...taken.map(({ markup, names }) => ({ id: names[0] as string, markup, names })),
  );
}

/** What an object without a colour of its own is filled with. */
const fillOf = ({ kind, style }: FormatObject) =>
  style?.fill ?? (kind === "text" ? "#000000" : "none");

/** The paint that differs. */
function paint(
  part: Part,
  was: FormatObject,
  now: FormatObject,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  const [a, b] = [was.style ?? {}, now.style ?? {}];
  const through = (name: string) => Number(seenPaint(part, name) ?? 1) || 0;
  const opacity = (b.opacity ?? 1) as number;
  if ((a.opacity ?? 1) !== opacity) {
    const filled = now.kind === "group" || now.kind === "layer" ? undefined : fillOf(was);
    const by =
      filled === undefined ? 1 : through(filled === "none" ? "stroke-opacity" : "fill-opacity");
    if (by && opacity <= by) out.opacity = opacity === by ? undefined : written(opacity / by);
    else
      Object.assign(out, { opacity: written(opacity), "fill-opacity": "1", "stroke-opacity": "1" });
  }
  if (now.kind === "group" || now.kind === "layer") return out;
  if (fillOf(was) !== fillOf(now)) out.fill = fillOf(now);
  const [from, to] = [a.stroke ?? "none", b.stroke ?? "none"];
  if (from !== to) out.stroke = to;
  if (to !== "none") {
    if (from === "none" || (a.width ?? 1) !== (b.width ?? 1))
      out["stroke-width"] = written((b.width ?? 1) as number);
    const dash = (b.dash ?? []).map(written).join(" ");
    if ((a.dash ?? []).map(written).join(" ") !== dash) out["stroke-dasharray"] = dash || "none";
  }
  return out;
}

const PLACED: Record<string, readonly [string, string]> = {
  rect: ["x", "y"],
  image: ["x", "y"],
  use: ["x", "y"],
  foreignObject: ["x", "y"],
  text: ["x", "y"],
  circle: ["cx", "cy"],
  ellipse: ["cx", "cy"],
};
/** What says the form of one element and nothing of another. */
const FORM = [
  ...["x", "y", "width", "height", "rx", "ry", "cx", "cy", "r"],
  ...["x1", "y1", "x2", "y2", "points", "d", "pathLength"],
];
/** The element of an object that became one of another kind. */
const ELEMENT: Record<string, string> = { rectangle: "rect", ellipse: "ellipse", path: "path" };
const inLines = (part: Part) => part.children.some((c) => attribute(c, "x") ?? attribute(c, "y"));

/** What of an element differs, as changes of its text. */
function differences(file: File, part: Part, was: FormatObject, now: FormatObject): Edit[] {
  const { text, draft, prefix } = file;
  const changes: Record<string, string | undefined> = {};
  const paints: Record<string, string | undefined> = {};
  const edits: Edit[] = [];
  let name = part.name;
  const p = now.props;
  const size = { w: Number(p.w ?? 0), h: Number(p.h ?? 0) };
  let aside = 0;
  let placed = !sameMatrix(was.m, now.m);
  /** It is another element from now on, such as a shape that was cut, and one again that was: what
   * it had as the one it was says nothing any more. */
  const other = now.kind === was.kind ? undefined : ELEMENT[now.kind];
  const wrapped = attribute(part, DATA) !== undefined && !isPlain(now);
  if (wrapped) {
    const data = dataOf(now);
    const inner = draft.markup(now.id);
    changes[DATA] = data;
    if (part.inside && text.slice(...part.inside) !== inner)
      edits.push({ at: part.inside, to: inner });
  } else if (other) {
    Object.assign(paints, paint(part, was, now));
    placed = true;
    name = other;
    for (const own of FORM) if (attribute(part, own) !== undefined) changes[own] = undefined;
    if (now.kind === "rectangle")
      Object.assign(changes, {
        width: written(size.w),
        height: written(size.h),
        ...(p.r ? { rx: written(Number(p.r)) } : {}),
      });
    else if (now.kind === "ellipse")
      Object.assign(changes, { rx: written(size.w / 2), ry: written(size.h / 2) });
    else {
      const pieces = p.pieces as Piece[];
      changes.d = pathOf(pieces);
      if (pieces.length > 1) paints["fill-rule"] = "evenodd";
    }
  } else if (isPlain(now)) {
    Object.assign(paints, paint(part, was, now));
    const differs = !sameJson(was.props, p);
    if (now.kind === "rectangle" && differs) {
      if (was.props.w !== p.w) changes.width = written(size.w);
      if (was.props.h !== p.h) changes.height = written(size.h);
      if ((was.props.r ?? 0) !== (p.r ?? 0))
        Object.assign(changes, { rx: p.r ? written(Number(p.r)) : undefined, ry: undefined });
    } else if (now.kind === "ellipse" && differs) {
      placed = true;
      if (name === "circle" && near(size.w, size.h, 1e-9)) changes.r = written(size.w / 2);
      else {
        if (name === "circle") Object.assign(changes, { r: undefined });
        name = "ellipse";
        Object.assign(changes, { rx: written(size.w / 2), ry: written(size.h / 2) });
      }
    } else if (now.kind === "path" && differs) {
      const pieces = p.pieces as Piece[];
      const [one] = pieces;
      const straight = pieces.length === 1 && !one?.points.some((a) => a.in || a.out);
      const points = one?.points ?? [];
      const plain = (closed: boolean) => straight && !!one?.closed === closed;
      if (name === "line" && plain(false) && points.length === 2)
        points.forEach(({ x, y }, i) => {
          changes[`x${i + 1}`] = written(x);
          changes[`y${i + 1}`] = written(y);
        });
      else if ((name === "polyline" && plain(false)) || (name === "polygon" && plain(true)))
        changes.points = points.map(({ x, y }) => `${written(x)},${written(y)}`).join(" ");
      else {
        if (name !== "path")
          for (const own of ["x1", "y1", "x2", "y2", "points"]) changes[own] = undefined;
        name = "path";
        changes.d = pathOf(pieces);
      }
    } else if (now.kind === "text") {
      const [letters, lead] = [Number(p.size ?? 16), Number(p.lead ?? LEAD)];
      const align = ({ center: 0.5, right: 1 } as Record<string, number>)[String(p.align)] ?? 0;
      const weight = Number(p.weight ?? 400) >= 500 ? 600 : undefined;
      const lines = String(p.text ?? "").split("\n");
      const before = was.props;
      if (Number(before.size ?? 16) !== letters) paints["font-size"] = written(letters);
      if ((before.weight === 600 ? 600 : undefined) !== weight)
        paints["font-weight"] = weight ? "600" : "400";
      if (anchorOf(part) !== align)
        paints["text-anchor"] = align === 1 ? "end" : align ? "middle" : "start";
      const apart = lines.length > 1 && !near(Number(before.lead ?? LEAD), lead, 2e-3);
      const larger = lines.length > 1 && Number(before.size ?? 16) !== letters;
      if (before.text !== p.text || apart || larger) {
        const inner = linesOf(now, attribute(part, "x") ?? "0", prefix);
        if (part.inside) edits.push({ at: part.inside, to: inner });
      }
      aside = align * Math.max(0, ...lines.map((line) => draft.widthOf(line, letters, weight)));
      size.h = upTo(letters, lead);
      placed ||= differs;
    }
  }
  if (placed && !file.its.fixed.has(now.id)) {
    const [a, b, c, d, x, y] = now.m;
    const flat = near(a, 1, 1e-9) && near(d, 1, 1e-9) && near(b, 0, 1e-9) && near(c, 0, 1e-9);
    const names = PLACED[name];
    const many = part.name === "text" && (inLines(part) || String(p.text ?? "").includes("\n"));
    if (names && flat && !wrapped && !many && attribute(part, "transform") === undefined) {
      const [dx, dy] =
        now.kind === "ellipse"
          ? [size.w / 2, size.h / 2]
          : now.kind === "text"
            ? [aside, size.h]
            : [0, 0];
      // as it is written already, or 0 and not written
      for (const [own, value] of [
        [names[0], x + dx],
        [names[1], y + dy],
      ] as const)
        if (other || !near(number(part, own) ?? Number.NaN, value, 5e-4))
          changes[own] = written(value);
    } else {
      // another one has no place of its own beside its transform
      const from = other === "ellipse" ? shift(-size.w / 2, -size.h / 2) : shift(0, 0);
      const [, , , , ox, oy] =
        wrapped || other || part.name === "g" ? from : offsetOf(part, size, aside);
      changes.transform = writeTransform(times(now.m, shift(-ox, -oy)));
    }
  }
  if (!!was.hidden !== !!now.hidden) {
    Object.assign(paints, { display: now.hidden ? "none" : undefined });
    if (!now.hidden) paints.visibility = undefined;
  }
  if (!!was.locked !== !!now.locked) Object.assign(changes, lock(part, !!now.locked));
  if (was.name !== now.name && now.kind !== "text") {
    const own = attribute(file.root, "xmlns:inkscape") ? "inkscape:label" : "data-name";
    Object.assign(changes, {
      "inkscape:label": undefined,
      "data-name": undefined,
      [own]: now.name,
    });
  }
  if (now.kind === "layer" && was.kind !== "layer")
    changes[attribute(file.root, "xmlns:inkscape") ? "inkscape:groupmode" : "data-layer"] =
      attribute(file.root, "xmlns:inkscape") ? "layer" : "true";
  Object.assign(changes, paintedAll(part, paints));
  if (name !== part.name) {
    const at = (from: number) => text.indexOf(part.name, from);
    const head = at(part.at[0]);
    edits.push({ at: [head, head + part.name.length], to: name });
    if (part.inside) {
      const foot = at(part.inside[1]);
      edits.push({ at: [foot, foot + part.name.length], to: name });
    }
  }
  return [...edits, ...attributeEdits(text, part, changes)];
}

export function writeObjects(
  text: string,
  known: Partial<Known>,
  objects: readonly FormatObject[],
  draft: FormatDraft,
): { text: string; known: string } {
  const file = new File(text, known, draft);
  arrange(file, objects);
  // a text that got a width of its own, or lost it, is another element; so is a line of ours that
  // became an object that SVG has words for
  const others = objects.flatMap((now): Edit[] => {
    const part = file.byId.get(now.id);
    if (!part) return [];
    const same =
      now.kind === "text"
        ? (part.name === "text") === isPlain(now)
        : attribute(part, DATA) === undefined || !isPlain(now);
    if (same) return [];
    return [{ at: part.at, to: fresh(now, file.prefix, draft) }];
  });
  if (others.length) {
    file.text = applied(file.text, others);
    file.read();
  }
  const was = new Map(file.its.objects.map((object) => [object.id, object]));
  const edits: Edit[] = [];
  for (const now of objects) {
    const [before, part] = [was.get(now.id), file.byId.get(now.id)];
    if (before && part) edits.push(...differences(file, part, before, now));
  }
  file.text = applied(file.text, edits);
  return { text: file.text, known: file.known() };
}
