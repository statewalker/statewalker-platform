// The editor of a drawing: what is selected, what the hand does, and the way back. It draws no
// toolbar and no panel: it gives the page its tools, its layers and the values of what is selected
// (core.sdk/client), and the page draws them.

import type {
  DocumentProperties,
  EditorTool,
  InstanceContext,
  OutlineEntry,
} from "@statewalker/core.sdk/client";
import type { Label } from "../src/labels.js";
import {
  type Matrix,
  type Point,
  readTransform,
  shift,
  times,
  writeTransform,
} from "../src/matrix.js";
import {
  around,
  type Box,
  drawnIn,
  EMPTY,
  fitted,
  hide,
  isGroup,
  isHidden,
  isLayer,
  isLocked,
  isLockedHere,
  keyOf,
  lock,
  moved,
  type NewShape,
  nameOf,
  painted,
  paintOf,
  plainWords,
  seenPaint,
  shapeBetween,
  sized,
} from "../src/shapes.js";
import {
  attribute,
  type Changed,
  type Changes,
  doubled,
  encode,
  type Part,
  readParts,
  swapped,
  withAttributes,
  withChild,
  without,
  withWords,
} from "../src/source.js";
import { Canvas } from "./canvas.js";

export type Translate = (key: Label) => string;
type Hand = "select" | NewShape | "text";

const SVG = "http://www.w3.org/2000/svg";
const HAND: readonly { id: Hand; icon: string; key: string }[] = [
  { id: "select", icon: "mouse-pointer", key: "V" },
  { id: "rectangle", icon: "square", key: "R" },
  { id: "ellipse", icon: "circle", key: "E" },
  { id: "line", icon: "slash", key: "L" },
  { id: "text", icon: "type", key: "T" },
];
const ZOOMS = [25, 50, 100, 200, 400, 800];
/** How far the pointer goes before it drags. */
const DRAG = 3;
/** Changes of one kind that follow so closely are taken back together. */
const TOGETHER = 800;
/** How many changes can be taken back. */
const KEPT = 200;

/** A handle of the selection: which sides of its box it moves. */
type Side = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];
const SIDES: readonly Side[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];
const CURSORS = ["nwse", "ns", "nesw", "ew", "nwse", "ns", "nesw", "ew"];

interface Before {
  text: string;
  selected: string | undefined;
}

/** What goes on between the pointer's press and its release. */
interface Drag {
  move(at: Point, e: PointerEvent): void;
  end(at: Point, far: boolean): void;
  cancel(): void;
}

export interface EditorOptions {
  context: InstanceContext;
  t: Translate;
  /** Nobody changes it here. */
  reading: boolean;
  onChange(text: string): void;
  onSave(): void;
}

export class DrawingEditor {
  readonly element = document.createElement("div");
  readonly #canvas: Canvas;
  readonly #note = document.createElement("p");
  #text = "";
  #parts: readonly Part[] = [];
  #selected: string | undefined;
  #hand: Hand = "select";
  #zoom: number | "fit" = "fit";
  #undo: Before[] = [];
  #redo: Before[] = [];
  #last = { kind: "", at: 0 };
  #paint = { fill: "#7aa6d8", stroke: "none", width: "2" };
  #drag: Drag | undefined;
  #writing: HTMLInputElement | undefined;
  readonly #resize: ResizeObserver | undefined;

  constructor(readonly options: EditorOptions) {
    const { t } = options;
    this.element.className = "sw-fill flex min-h-0 flex-1 flex-col";
    this.#note.className = "p-3 text-sm text-muted-foreground";
    this.#note.setAttribute("role", "status");
    this.#canvas = new Canvas(t("canvas"), () => this.#mark());
    this.element.append(this.#note, this.#canvas.element);
    const kept = options.context.state?.get("zoom");
    if (typeof kept === "number" && ZOOMS.includes(kept)) this.#zoom = kept;
    const { over, element: room } = this.#canvas;
    over.addEventListener("pointerdown", (e) => this.#press(e));
    over.addEventListener("dblclick", (e) => this.#deeper(e));
    over.addEventListener("keydown", (e) => this.#key(e));
    room.addEventListener("wheel", (e) => this.#wheel(e), { passive: false });
    this.#resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => this.#zoom === "fit" && this.#canvas.zoom(this.#canvas.fit()));
    this.#resize?.observe(room);
  }

  get zoom(): number | undefined {
    return this.#zoom === "fit" ? undefined : this.#zoom;
  }

  /** The text from elsewhere: a file as it opens, another's change of it. */
  setText(text: string): void {
    if (text === this.#text && this.#parts.length) return;
    // the shape in the hand may be gone, or elsewhere in the text
    this.#letGo();
    // what others changed since isn't ours to take back
    this.#undo = [];
    this.#redo = [];
    this.#show(text);
  }

  dispose(): void {
    this.#finishWriting(false);
    this.#resize?.disconnect();
    for (const tell of ["tools", "outline", "selection", "properties"] as const)
      this.options.context[tell]?.(undefined);
  }

  // ── what is shown ───────────────────────────────────────────────────────────────────────

  /** Shows `text`; false when it is no drawing. `pick` finds what is selected in it. */
  #show(text: string, pick?: (parts: readonly Part[]) => Part | undefined): boolean {
    this.#text = text;
    // a file made a moment ago has nothing in it
    const shown = text.trim() ? text : EMPTY;
    this.#parts = readParts(shown) ?? [];
    const can = this.#canvas.show(shown);
    if (!can) this.#parts = [];
    else if (pick) {
      const found = pick(this.#parts);
      this.#selected = found && keyOf(found);
    }
    this.#note.textContent = can ? "" : this.options.t("unreadable");
    this.#note.hidden = can;
    this.#canvas.element.hidden = !can;
    this.#rescale();
    return can;
  }

  #rescale(): void {
    this.#canvas.zoom(this.#zoom === "fit" ? this.#canvas.fit() : this.#zoom / 100);
    this.#tell();
  }

  get #root(): Part | undefined {
    return this.#parts[0];
  }
  get #part(): Part | undefined {
    return this.#selected === undefined ? undefined : this.#find(this.#selected);
  }
  /** What is selected, when it may be changed. */
  get #own(): Part | undefined {
    const part = this.#part;
    return part && !this.options.reading && !isLocked(part) ? part : undefined;
  }

  /** The part known by `key`, in the text as it is now. */
  #find(key: string): Part | undefined {
    return this.#parts.find((p) => keyOf(p) === key);
  }
  /** Ends what the pointer is doing: nothing of it is kept. */
  #letGo(): void {
    const drag = this.#drag;
    this.#drag = undefined;
    drag?.cancel();
  }
  /** Before another change: what the pointer does ends, the words typed are taken. Parts found
   * before may be elsewhere in the text after it. */
  #settle(): void {
    this.#letGo();
    this.#finishWriting(true);
  }
  /** What `part` is once all else is settled, when it may be changed. */
  #settled(part: Part): Part | undefined {
    const key = keyOf(part);
    this.#settle();
    const now = this.#find(key);
    return now && !this.options.reading && !isLocked(now) ? now : undefined;
  }

  #select(part: Part | undefined): void {
    this.#selected = part && keyOf(part);
    this.#mark();
    this.#tell();
  }

  /** Draws the outline of what is selected, and the handles that size it. */
  #mark(): void {
    const { over } = this.#canvas;
    over.replaceChildren();
    const part = this.#part;
    const box = part?.parent && this.#canvas.boxOf(part);
    const corners = box && part.parent && this.#canvas.corners(part.parent, box);
    if (!corners) return;
    const add = (name: string, values: Record<string, string | number>) => {
      const e = document.createElementNS(SVG, name);
      for (const [k, v] of Object.entries(values)) e.setAttribute(k, String(v));
      over.append(e);
      return e;
    };
    add("polygon", {
      points: corners.map((p) => `${p.x},${p.y}`).join(" "),
      class: "pointer-events-none fill-none stroke-primary",
      "data-selected": this.#selected ?? "",
    });
    if (!this.#own || this.#hand !== "select") return;
    const [a, b, , d] = corners as [Point, Point, Point, Point];
    const reach = globalThis.matchMedia?.("(pointer: coarse)").matches ? 28 : 9;
    const [wide, high] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(d.x - a.x, d.y - a.y)];
    SIDES.forEach(([sx, sy], i) => {
      // a line's box may be flat: no handles for a side it hasn't
      if ((sy !== 0 && !box.height && sx === 0) || (sx !== 0 && !box.width && sy === 0)) return;
      // those of a small shape leave room to take it by, and to tell them apart
      const last = sx >= 0 && sy >= 0 && sx + sy === 2;
      if (!last && ((sx <= 0 && wide && wide < reach * 2) || (sy <= 0 && high && high < reach * 2)))
        return;
      if ((sx === 0 && wide < reach * 3) || (sy === 0 && high < reach * 3)) return;
      const [u, v] = [(sx + 1) / 2, (sy + 1) / 2];
      const x = a.x + (b.x - a.x) * u + (d.x - a.x) * v;
      const y = a.y + (b.y - a.y) * u + (d.y - a.y) * v;
      const square = (size: number, more: Record<string, string | number>) =>
        add("rect", { x: x - size / 2, y: y - size / 2, width: size, height: size, ...more });
      square(9, { class: "pointer-events-none fill-background stroke-primary" });
      square(reach, {
        "data-handle": i,
        class: "fill-transparent",
        style: `cursor:${CURSORS[i]}-resize`,
      });
    });
  }

  // ── changes ─────────────────────────────────────────────────────────────────────────────

  /** Changes the file; `pick` finds what is selected after. Changes of one `kind` in a row are
   * taken back together. */
  #edit(text: string, pick?: (parts: readonly Part[]) => Part | undefined, kind = ""): void {
    if (text === this.#text || this.options.reading) return;
    const now = Date.now();
    const was = { undo: this.#undo, redo: this.#redo, last: this.#last };
    if (!kind || kind !== this.#last.kind || now - this.#last.at > TOGETHER)
      this.#undo = [...this.#undo.slice(1 - KEPT), { text: this.#text, selected: this.#selected }];
    this.#last = { kind, at: now };
    this.#redo = [];
    if (this.#write(text, pick)) return;
    ({ undo: this.#undo, redo: this.#redo, last: this.#last } = was);
    this.#tell();
  }

  /** False when `text` would be no drawing any more: the file stays as it is. */
  #write(text: string, pick?: (parts: readonly Part[]) => Part | undefined): boolean {
    const before = this.#text;
    if (!this.#show(text, pick)) {
      this.#show(before);
      return false;
    }
    this.options.onChange(text);
    return true;
  }

  #changed({ text, at }: Changed): void {
    this.#edit(text, (parts) => parts.find((p) => p.at[0] === at));
  }

  #change(part: Part, changes: Changes | undefined, kind = ""): void {
    if (!changes) return;
    this.#edit(withAttributes(this.#text, part, changes), (parts) => parts[part.n], kind);
  }

  #back(way: "undo" | "redo"): void {
    this.#settle();
    const [from, to] = way === "undo" ? [this.#undo, this.#redo] : [this.#redo, this.#undo];
    const was = from.pop();
    if (!was) return;
    to.push({ text: this.#text, selected: this.#selected });
    this.#selected = was.selected;
    this.#last = { kind: "", at: 0 };
    this.#write(was.text);
  }

  /** Paints what is selected, and what is drawn from now on. */
  #paintAs(name: "fill" | "stroke" | "stroke-width", value: string): void {
    const own = this.#own;
    const part = own && this.#settled(own);
    this.#paint = { ...this.#paint, [name === "stroke-width" ? "width" : name]: value };
    if (part) this.#change(part, this.#painted(part, name, value), name);
    else this.#tell();
  }

  #painted(part: Part, name: string, value: string): Changes {
    return painted(part, name, value, this.#canvas.overrules(part, name, value));
  }

  /** How `part` is painted, as it is seen. */
  #seen(part: Part, name: string): string | undefined {
    return this.#canvas.painted(part, name) ?? seenPaint(part, name);
  }

  /** Takes `part` over or under the one beside it. */
  #shift(part: Part, to: "up" | "down"): void {
    const beside = part.parent ? drawnIn(part.parent) : [];
    const other = beside[beside.indexOf(part) + (to === "up" ? 1 : -1)];
    if (other) this.#changed(swapped(this.#text, part, other));
  }

  /** Where a new shape goes: on the layer selected, or beside the shape that is. */
  #room(): Part | undefined {
    const part = this.#part;
    for (let p = part && isLayer(part) ? part : part?.parent; p; p = p.parent)
      if (!isLocked(p) && !isHidden(p)) return p;
    return this.#root;
  }

  /** A file with nothing in it has its page from its first shape on. */
  #ready(): void {
    if (!this.#text.trim()) this.#text = EMPTY;
  }

  get #prefix(): string {
    return /^<([\w-]+:)?svg/.exec(this.#text.slice(this.#root?.at[0] ?? 0))?.[1] ?? "";
  }

  /** The width of a line, and the size of a text, that suit the drawing. */
  #suits(parts: number): string {
    const { width, height } = this.#canvas.page;
    return String(Number((Math.max(width, height) / parts).toPrecision(2)));
  }

  // ── the hand ────────────────────────────────────────────────────────────────────────────

  #take(hand: Hand): void {
    this.#settle();
    this.#hand = hand;
    this.#canvas.over.style.cursor =
      hand === "select" ? "" : hand === "text" ? "text" : "crosshair";
    this.#mark();
    this.#tell();
  }

  #press(e: PointerEvent): void {
    if (e.button !== 0 || this.#drag) return;
    e.preventDefault();
    const { over } = this.#canvas;
    this.#finishWriting(true);
    over.focus({ preventScroll: true });
    const from = this.#canvas.at(e);
    const handle = (e.target as Element).getAttribute("data-handle");
    const drag = this.#dragFrom(from, handle === null ? undefined : SIDES[Number(handle)], e);
    if (!drag) return;
    this.#drag = drag;
    over.setPointerCapture?.(e.pointerId);
    let far = false;
    const move = (m: PointerEvent) => {
      if (this.#drag !== drag) return;
      const at = this.#canvas.at(m);
      far ||= Math.hypot(at.x - from.x, at.y - from.y) > DRAG;
      if (!far) return;
      // what is beside the shape goes while it moves
      this.options.context.selection?.(undefined);
      drag.move(at, m);
    };
    const end = (m: PointerEvent) => {
      over.removeEventListener("pointermove", move);
      over.removeEventListener("pointerup", end);
      over.removeEventListener("pointercancel", end);
      if (this.#drag !== drag) return;
      this.#drag = undefined;
      if (m.type === "pointercancel") drag.cancel();
      else drag.end(this.#canvas.at(m), far);
    };
    over.addEventListener("pointermove", move);
    over.addEventListener("pointerup", end);
    over.addEventListener("pointercancel", end);
  }

  #dragFrom(from: Point, side: Side | undefined, e: PointerEvent): Drag | undefined {
    if (this.#hand === "text") {
      this.#typeAt(from);
      return undefined;
    }
    if (this.#hand !== "select") return this.#drawing(this.#hand, from);
    if (side && this.#own) return this.#sizing(this.#own, side);
    const found = this.#canvas.pick(from);
    const own = this.#part;
    // what is selected within a group stays so, clicked again
    const same = own && found && own.at[0] >= found.at[0] && own.at[1] <= found.at[1];
    const part = same && this.#canvas.pick(from, own.parent) === own ? own : found;
    if (part !== own) this.#select(part);
    return part && this.#own ? this.#moving(part, from) : this.#panning(e);
  }

  /** The room moves under the hand. */
  #panning({ clientX, clientY }: PointerEvent): Drag {
    const { element } = this.#canvas;
    const { scrollLeft, scrollTop } = element;
    return {
      move: (_, e) =>
        element.scrollTo(scrollLeft + clientX - e.clientX, scrollTop + clientY - e.clientY),
      end: () => this.#tell(),
      cancel: () => this.#tell(),
    };
  }

  /** Shows `part` as it would be, its file as it is. */
  #preview(part: Part, by: Matrix): void {
    const own = readTransform(attribute(part, "transform"));
    if (!own) return;
    const transform = writeTransform(times(by, own)) ?? "";
    this.#canvas.nodeOf(part)?.setAttribute("transform", transform);
  }

  /** Shows the file as it is again. */
  #again = () => this.#show(this.#text);

  #moving(part: Part, from: Point): Drag {
    const group = part.parent as Part;
    const start = this.#canvas.into(group, from);
    const by = (at: Point, straight: boolean) => {
      const to = this.#canvas.into(group, at);
      if (!to || !start) return { x: 0, y: 0 };
      const d = { x: to.x - start.x, y: to.y - start.y };
      if (!straight) return d;
      return Math.abs(d.x) > Math.abs(d.y) ? { x: d.x, y: 0 } : { x: 0, y: d.y };
    };
    let last = { x: 0, y: 0 };
    return {
      move: (at, e) => {
        last = by(at, e.shiftKey);
        this.#preview(part, shift(last.x, last.y));
        this.#canvas.over.replaceChildren();
      },
      end: (_, far) => {
        if (!far) return this.#tell();
        this.#again();
        this.#change(part, moved(part, last.x, last.y));
      },
      cancel: this.#again,
    };
  }

  #sizing(part: Part, [sx, sy]: Side): Drag | undefined {
    const group = part.parent as Part;
    const box = this.#canvas.boxOf(part);
    if (!box) return undefined;
    const still = {
      x: sx < 0 ? box.x + box.width : box.x,
      y: sy < 0 ? box.y + box.height : box.y,
    };
    let last: Box = box;
    return {
      move: (at, e) => {
        const to = this.#canvas.into(group, at);
        if (!to) return;
        let w = sx ? (to.x - still.x) * sx : box.width;
        let h = sy ? (to.y - still.y) * sy : box.height;
        if ((e.shiftKey || part.name === "circle") && box.width && box.height) {
          const scale = Math.max(sx ? w / box.width : 0, sy ? h / box.height : 0);
          w = box.width * scale;
          h = box.height * scale;
        }
        // not turned over, and never gone
        const least = Math.max(box.width, box.height) / 1000;
        w = Math.max(w, box.width ? least : 0);
        h = Math.max(h, box.height ? least : 0);
        last = {
          x: sx < 0 ? still.x - w : still.x,
          y: sy < 0 ? still.y - h : still.y,
          width: w,
          height: h,
        };
        this.#preview(part, fitted(box, last));
        this.#canvas.over.replaceChildren();
      },
      end: (_, far) => {
        if (!far) return this.#tell();
        this.#again();
        this.#change(part, sized(part, box, last));
      },
      cancel: this.#again,
    };
  }

  #drawing(kind: NewShape, from: Point): Drag {
    const room = this.#room();
    const line = document.createElementNS(SVG, kind === "line" ? "line" : "rect");
    line.setAttribute("class", "fill-primary/10 stroke-primary");
    this.#canvas.over.replaceChildren(line);
    const end = (at: Point, even: boolean): Point => {
      if (!even) return at;
      const [dx, dy] = [at.x - from.x, at.y - from.y];
      if (kind === "line")
        return Math.abs(dx) > Math.abs(dy) ? { x: at.x, y: from.y } : { x: from.x, y: at.y };
      const by = Math.max(Math.abs(dx), Math.abs(dy));
      return { x: from.x + by * Math.sign(dx || 1), y: from.y + by * Math.sign(dy || 1) };
    };
    let last = from;
    return {
      move: (at, e) => {
        last = end(at, e.shiftKey);
        const { x, y, width, height } = around([from, last]);
        const values =
          kind === "line"
            ? { x1: from.x, y1: from.y, x2: last.x, y2: last.y }
            : { x, y, width, height, ...(kind === "ellipse" ? { rx: "50%", ry: "50%" } : {}) };
        for (const [k, v] of Object.entries(values)) line.setAttribute(k, String(v));
      },
      end: (_, far) => {
        // a click draws one of a size that can be seen
        const to = far ? last : { x: from.x + 100, y: from.y + (kind === "line" ? 0 : 60) };
        const a = room && this.#canvas.into(room, from);
        const b = room && this.#canvas.into(room, to);
        line.remove();
        if (!room || !a || !b) return;
        const width = this.#paint.width === "2" ? this.#suits(300) : this.#paint.width;
        this.#add(room, shapeBetween(kind, a, b, { ...this.#paint, width }, this.#prefix));
      },
      cancel: () => line.remove(),
    };
  }

  #add(room: Part, markup: string): void {
    const before = this.#text;
    this.#ready();
    const { text, at } = withChild(this.#text, room, markup);
    this.#text = before;
    this.#hand = "select";
    this.#canvas.over.style.cursor = "";
    this.#changed({ text, at });
  }

  /** Goes into the group under the pointer, or types a text's words anew. */
  #deeper(e: MouseEvent): void {
    const own = this.#part;
    if (this.#hand !== "select" || !own) return;
    if (this.#own && plainWords(this.#text, own) !== undefined) {
      this.#retype(own);
      return;
    }
    const next = isGroup(own) ? this.#canvas.pick(this.#canvas.at(e), own) : undefined;
    if (next) this.#select(next);
  }

  // ── words ───────────────────────────────────────────────────────────────────────────────

  #typeAt(at: Point): void {
    const { sheet } = this.#canvas;
    const wide = sheet.clientWidth;
    this.#writeWords(at, "", (words) => {
      if (!words) return this.#take("select");
      // found now: the text, and the zoom, may have changed since the field opened
      const room = this.#room();
      const by = sheet.clientWidth / wide || 1;
      const place = room && this.#canvas.into(room, { x: at.x * by, y: at.y * by });
      if (!room || !place) return this.#take("select");
      const size = this.#suits(20);
      const p = this.#prefix;
      const fill = this.#paint.fill === "none" ? "#333333" : this.#paint.fill;
      const [x, y] = [place.x, place.y].map((n) => String(Number(n.toFixed(3))));
      this.#add(
        room,
        `<${p}text x="${x}" y="${y}" font-family="sans-serif" font-size="${size}" fill="${encode(fill)}">${encode(words)}</${p}text>`,
      );
    });
  }

  #retype(part: Part): void {
    const box = this.#canvas.boxOf(part);
    const corner = box && part.parent && this.#canvas.corners(part.parent, box)?.[3];
    if (!corner) return;
    const key = keyOf(part);
    const was = plainWords(this.#text, part) ?? "";
    this.#writeWords(corner, was, (words) => {
      // found now: the text may have changed since the field opened
      const now = this.#find(key);
      const said = now && plainWords(this.#text, now);
      // without an `id` another text may have come in its place
      if (!words || said === undefined || (said !== was && !attribute(now as Part, "id"))) return;
      if (!isLocked(now as Part)) this.#retyped(now as Part, words);
    });
  }

  #retyped(part: Part, words: string): void {
    this.#edit(withWords(this.#text, part, words), (parts) => parts[part.n]);
  }

  #written: ((words: string) => void) | undefined;
  #writeWords(at: Point, words: string, done: (words: string) => void): void {
    const field = document.createElement("input");
    field.type = "text";
    field.value = words;
    field.setAttribute("aria-label", this.options.t("words"));
    field.className =
      "absolute z-10 h-8 w-56 max-w-full rounded-md border bg-background px-2 text-sm shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring";
    field.style.left = `${at.x}px`;
    field.style.top = `${at.y + 4}px`;
    field.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        this.#finishWriting(e.key === "Enter");
        this.#canvas.over.focus({ preventScroll: true });
      }
    });
    field.addEventListener("blur", () => this.#finishWriting(true));
    this.#writing = field;
    this.#written = done;
    this.#canvas.sheet.append(field);
    // once the press that opened it is over
    setTimeout(() => field.isConnected && field.focus({ preventScroll: true }));
  }

  #finishWriting(take: boolean): void {
    const [field, done] = [this.#writing, this.#written];
    this.#writing = undefined;
    this.#written = undefined;
    if (!field) return;
    const words = field.value.trim();
    field.remove();
    if (take) done?.(words);
    else if (this.#hand === "text") this.#take("select");
  }

  // ── the keys and the wheel ──────────────────────────────────────────────────────────────

  #key(e: KeyboardEvent): void {
    // a change by key ends what the pointer does
    if (this.#drag && /^(Arrow.*|Backspace|Enter)$/.test(e.key)) this.#letGo();
    const part = this.#own;
    const by = e.shiftKey ? 10 : 1;
    const step = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    }[e.key];
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") {
      if (this.#drag) {
        this.#letGo();
        this.#tell();
      } else if (this.#hand !== "select") this.#take("select");
      else if (this.#part) this.#select(undefined);
      else return;
    } else if (step && part) this.#change(part, moved(part, step[0] ?? 0, step[1] ?? 0), "step");
    else if (e.key === "Backspace" && part) this.#remove(part);
    else if (e.key === "Enter" && part && plainWords(this.#text, part) !== undefined)
      this.#retype(part);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  #remove(part: Part): void {
    this.#edit(without(this.#text, part), () => undefined);
  }

  #wheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const now = this.#zoom === "fit" ? this.#canvas.fit() * 100 : this.#zoom;
    const next = e.deltaY < 0 ? ZOOMS.find((z) => z > now + 1) : ZOOMS.findLast((z) => z < now - 1);
    if (next) this.#zoomTo(next);
  }

  #zoomTo(zoom: number | "fit"): void {
    this.#letGo();
    this.#zoom = zoom;
    this.options.context.state?.changed();
    this.#rescale();
  }

  // ── what the page draws ─────────────────────────────────────────────────────────────────

  #tell(): void {
    const { context } = this.options;
    context.tools?.(this.#tools());
    context.outline?.(this.#layers());
    context.properties?.(this.#properties());
    const part = this.#own;
    const { element: within, over } = this.#canvas;
    context.selection?.(
      part && this.#hand === "select" && this.#canvas.boxOf(part)
        ? {
            kind: "shape",
            within,
            rect: () => over.querySelector("[data-selected]")?.getBoundingClientRect() ?? undefined,
            focus: () => over.focus({ preventScroll: true }),
          }
        : undefined,
    );
  }

  #tools(): EditorTool[] | undefined {
    if (!this.#root) return undefined;
    const { t, onSave } = this.options;
    const part = this.#own;
    const zoom: EditorTool = {
      id: "zoom",
      label: t("zoom"),
      group: "zoom",
      menu: "view",
      value: {
        type: "choice",
        is: String(this.#zoom),
        choices: [
          { id: "fit", label: t("fit") },
          ...ZOOMS.map((z) => ({ id: String(z), label: `${z}%` })),
        ],
        set: (id) => this.#zoomTo(id === "fit" ? "fit" : Number(id)),
      },
    };
    if (this.options.reading) return [zoom];
    const beside = part?.parent ? drawnIn(part.parent) : [];
    const at = part ? beside.indexOf(part) : -1;
    const of = (
      id: Label,
      icon: string,
      run: (part: Part) => void,
      more: Partial<EditorTool> = {},
    ): EditorTool => ({
      id,
      label: t(id),
      icon,
      group: "shape",
      menu: "edit",
      atSelection: true,
      enabled: !!part,
      run: () => {
        const now = part && this.#settled(part);
        if (now) run(now);
      },
      ...more,
    });
    return [
      {
        id: "save",
        label: ["tools.save", "Save"],
        icon: "save",
        group: "save",
        menu: "file",
        key: "Ctrl+S",
        run: () => {
          this.#settle();
          onSave();
        },
      },
      {
        id: "undo",
        label: ["tools.undo", "Undo"],
        icon: "undo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Z",
        enabled: this.#undo.length > 0,
        run: () => this.#back("undo"),
      },
      {
        id: "redo",
        label: ["tools.redo", "Redo"],
        icon: "redo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Shift+Z",
        enabled: this.#redo.length > 0,
        run: () => this.#back("redo"),
      },
      ...HAND.map(
        ({ id, icon, key }): EditorTool => ({
          id,
          label: t(id),
          icon,
          key,
          inHand: true,
          pressed: this.#hand === id,
          run: () => this.#take(id),
        }),
      ),
      this.#color("fill"),
      this.#color("stroke"),
      of("duplicate", "copy", (p) => this.#changed(doubled(this.#text, p)), {
        key: "Ctrl+D",
      }),
      of("raise", "arrow-up", (p) => this.#shift(p, "up"), {
        enabled: at >= 0 && at < beside.length - 1,
      }),
      of("lower", "arrow-down", (p) => this.#shift(p, "down"), {
        enabled: at > 0,
      }),
      of("remove", "trash-2", (p) => this.#remove(p), { key: "Delete" }),
      zoom,
    ];
  }

  /** The color of what is selected, or else of what is drawn next. */
  #color(name: "fill" | "stroke"): EditorTool {
    const part = this.#own;
    const seen = part && this.#seen(part, name);
    return {
      id: name,
      label: this.options.t(name),
      group: "paint",
      atSelection: true,
      value: {
        type: "color",
        line: name === "stroke",
        is: part ? (seen ?? (name === "fill" ? "#000000" : "none")) : this.#paint[name],
        set: (value) => this.#paintAs(name, value),
      },
    };
  }

  #layers() {
    const root = this.#root;
    if (!root) return undefined;
    const { t, reading } = this.options;
    const kinds: Record<string, string> = {
      g: t("group"),
      rect: t("rectangle"),
      circle: t("circle"),
      ellipse: t("ellipse"),
      line: t("line"),
      text: t("text"),
      image: t("image"),
    };
    // what lies over the others comes first
    const entries = (of: Part): OutlineEntry[] =>
      drawnIn(of)
        .map((part): OutlineEntry => {
          const id = keyOf(part);
          const children = entries(part);
          return {
            id,
            label: nameOf(this.#text, part) ?? kinds[part.name] ?? t("shape"),
            hidden: isHidden(part),
            locked: isLockedHere(part),
            ...(children.length ? { children } : {}),
          };
        })
        .reverse();
    const on = (run: (part: Part, on: boolean) => Changes) => (id: string, value: boolean) => {
      this.#settle();
      const part = this.#find(id);
      if (!part) return;
      const selected = this.#selected;
      const changes = run(part, value);
      this.#edit(withAttributes(this.#text, part, changes), (parts) =>
        parts.find((p) => keyOf(p) === selected),
      );
    };
    return {
      entries: entries(root),
      layers: true,
      ...(this.#selected === undefined ? {} : { active: this.#selected }),
      go: (id: string) => {
        this.#settle();
        const part = this.#find(id);
        if (!part) return;
        this.#select(part);
        this.#canvas.nodeOf(part)?.scrollIntoView?.({ block: "nearest" });
        this.#canvas.over.focus({ preventScroll: true });
      },
      ...(reading
        ? {}
        : {
            hide: on(hide),
            lock: on(lock),
            move: (id: string, to: "up" | "down") => {
              const shown = this.#find(id);
              const part = shown && this.#settled(shown);
              if (part) this.#shift(part, to);
            },
          }),
    };
  }

  #properties(): DocumentProperties | undefined {
    if (!this.#root || this.options.reading) return undefined;
    const { t } = this.options;
    const part = this.#own;
    const text = (
      id: Label,
      is: string,
      set: (value: string) => void,
      group = "paint",
    ): EditorTool => ({ id, label: t(id), group, value: { type: "text", is, set } });
    const amount = (value: string): number | undefined => {
      const n = Number(value.replace(",", ".").replace(/[%\s]|px/g, ""));
      return value.trim() && Number.isFinite(n) ? n : undefined;
    };
    const width = text(
      "stroke-width",
      (part ? this.#seen(part, "stroke-width") : this.#paint.width) ?? "1",
      (value) => {
        const n = amount(value);
        if (n !== undefined && n >= 0) this.#paintAs("stroke-width", String(n));
      },
    );
    const colors = [this.#color("fill"), this.#color("stroke"), width];
    if (!part) return { of: t("next"), fields: colors };
    const painting = part.name === "line" ? colors.slice(1) : colors;
    const words = plainWords(this.#text, part);
    const box = this.#canvas.boxOf(part);
    /** Changes what is selected, as it is by then. */
    const on = (run: (part: Part) => void) => {
      const now = this.#settled(part);
      if (now) run(now);
    };
    const place = (id: keyof Box): EditorTool[] =>
      box
        ? [
            text(
              id,
              String(Number(box[id].toFixed(2))),
              (value) => {
                const n = amount(value);
                const size = id === "width" || id === "height";
                if (n === undefined || (size && n <= 0)) return;
                on((now) => {
                  const from = this.#canvas.boxOf(now);
                  if (!from) return;
                  const to = { ...from, [id]: n };
                  const by = size ? sized(now, from, to) : moved(now, to.x - from.x, to.y - from.y);
                  this.#change(now, by);
                });
              },
              "place",
            ),
          ]
        : [];
    const opacity = Number(this.#canvas.painted(part, "opacity") ?? paintOf(part, "opacity") ?? 1);
    return {
      of: nameOf(this.#text, part) ?? t("shape"),
      fields: [
        ...(words === undefined
          ? []
          : [
              text("words", words, (value) => {
                if (value.trim()) on((now) => this.#retyped(now, value.trim()));
              }),
              text("font-size", this.#seen(part, "font-size") ?? "16", (value) => {
                const n = amount(value);
                if (n && n > 0)
                  on((now) => this.#change(now, this.#painted(now, "font-size", String(n))));
              }),
            ]),
        ...(isGroup(part) || part.name === "image" ? [] : painting),
        text("opacity", `${Math.round(opacity * 100)}%`, (value) => {
          const n = amount(value);
          if (n === undefined) return;
          const to = Math.min(Math.max(n, 0), 100) / 100;
          on((now) => {
            const all = to === 1 && !this.#canvas.overrules(now, "opacity", "1");
            this.#change(
              now,
              all ? painted(now, "opacity", undefined) : this.#painted(now, "opacity", String(to)),
            );
          });
        }),
        ...place("x"),
        ...place("y"),
        ...place("width"),
        ...place("height"),
      ],
    };
  }
}
