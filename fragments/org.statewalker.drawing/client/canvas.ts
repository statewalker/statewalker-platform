// The hand on the drawing: what a pointer, the wheel and the keys do. What is taken and where it can
// go is asked of the runtime (src/views.ts); what is seen meanwhile is drawn here, so nothing waits
// for an answer while the hand moves. A path and a text are made here alone, and told when they are
// done.

import { dotAt } from "@statewalker/geo.shape-tiles";
import type { Keys } from "../src/model/gestures.js";
import type { Touch } from "../src/model/ink.js";
import {
  at,
  type Box,
  inverse,
  joined,
  type Matrix,
  moved,
  type Point,
  SAME,
} from "../src/model/matrix.js";
import type { Piece } from "../src/model/outline.js";
import { gripMoved, pointed, rounded, type Spot, without } from "../src/model/points.js";
import { type Node, Scene, type Style } from "../src/model/scene.js";
import type { Camera, EditorModel, HandModel } from "../src/views.js";
import type { Board } from "./board.js";
import { Inks } from "./ink.js";
import { drawOver, gripsOf, type Shown } from "./overlay.js";
import { Pen, straightened } from "./pen.js";
import { Preview } from "./preview.js";
import { type TextProps, Typing } from "./typing.js";

/** What is made with the pointer, and how it looks then. */
export const MAKERS = ["ink", "marker", "rectangle", "ellipse", "arrow", "path", "text"] as const;
export type Maker = (typeof MAKERS)[number];
/** A kind that another fragment adds, made from one place to another. */
type Other = `other:${string}`;
const otherOf = (tool: Tool) => (tool.startsWith("other:") ? tool.slice(6) : undefined);
/** What the pointer does: it takes and moves objects, it moves the view, it takes ink away, or it
 * makes something. */
export type Tool = "select" | "hand" | "eraser" | Maker | Other;
const isMaker = (tool: Tool): tool is Maker => (MAKERS as readonly string[]).includes(tool);
/** A pen and a highlighter write, and go on writing. */
const writes = (tool: Tool): tool is "ink" | "marker" => tool === "ink" || tool === "marker";
/** What is new looks like this until somebody chooses otherwise: a shape, and what either writes. */
export interface Looks {
  shape: Style;
  ink: Style;
  marker: Style;
}
const LOOKS: Looks = {
  shape: { fill: "#dbe9ff", stroke: "#1f2933", width: 2 },
  ink: { stroke: "#1f2933", width: 4 },
  marker: { stroke: "#ffd23f", width: 18, opacity: 0.45 },
};
/** From the middle of the eraser to its edge, in pixels. */
const RUBBER = 8;
/** The button of a pen's other end. */
const TAIL = 5;
/** A new text's letters, in pixels where it is made. */
const LETTERS = 20;
/** What a click alone makes, in pixels. */
const CLICKED = { x: 120, y: 80 };
/** How near to a point of the path the pen is on it, in pixels. */
const NEAR = 8;

/** How far a pointer goes before it drags, in pixels. */
const DRAG = 3;
const LEAST = 0.005;
const MOST = 1024;
/** Around a drawing that fits. */
const MARGIN = 48;

export interface CanvasOptions {
  svg: SVGSVGElement;
  board: Board;
  shared(): EditorModel;
  /** The connection's own surface; nothing before it is there, and for who only reads. */
  hand(): HandModel | undefined;
  /** Runs an action of it: whether the runtime took it. */
  run(action: string, context?: object): Promise<boolean>;
  /** Reads what is long to hand over. */
  read(address: string): Promise<Node[]>;
  /** The person goes elsewhere, step by step, and is there. */
  going(camera: Camera): void;
  /** What a text field is called. */
  label(): string;
  /** Something the page's tools tell of changed: the tool, the zoom, a drag begun or over. */
  changed(): void;
}

/** A drag with something in the hand, from the press on. */
interface Drag {
  n: number;
  pointer: number;
  from: Point;
  /** On the screen. */
  start: Point;
  at?: Point;
  keys: Keys;
  /** What the press took is known. */
  asked: Promise<void>;
  preview?: Preview;
  /** It took nothing: a box to select with, or to write in. */
  empty?: boolean;
  /** What is being made. */
  makes?: Maker;
  /** And when another fragment says what it is: nothing of it is known before it is made. */
  other?: string;
  over?: boolean;
}

/** The pointer of a hand that the keys move. */
const KEYS = -1;
const keysOf = (e: MouseEvent | KeyboardEvent): Keys => ({
  shift: e.shiftKey,
  alt: e.altKey,
  ctrl: e.ctrlKey || e.metaKey,
});
const sameKeys = (a: Keys, b: Keys) => a.shift === b.shift && a.alt === b.alt && a.ctrl === b.ctrl;
const coarse = () => !!globalThis.matchMedia?.("(pointer: coarse)").matches;

export class Canvas {
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  tool: Tool = "select";
  /** How the next things made look. */
  looks: Looks = LOOKS;
  readonly #inks: Inks;
  /** The pointer that writes. */
  #writes: number | undefined;
  /** Something more was written since it was drawn. */
  #wet = false;
  /** Whoever has a pen writes with that, and moves the view with a finger. */
  #penSeen = false;
  #rubs:
    | { pointer: number; n: number; way: Point[]; begun?: boolean; asked?: Promise<unknown> }
    | undefined;
  /** The path whose points are shown, and the one of them that is picked. */
  #open: { id: string; spot?: Spot | undefined } | undefined;
  #pen: Pen | undefined;
  /** A press ended the path: with the one before it, it is no double click on anything. */
  #ended = false;
  /** The pointer that pulls the pen's last point. */
  #pulls: number | undefined;
  #typing: Typing | undefined;
  /** Where the keys would make something. */
  #cross: Point | undefined;
  #n = 0;
  #drag: Drag | undefined;
  /** What was dropped, seen until the tiles show it. */
  #dropped: Preview | undefined;
  /** The fingers and pointers that are down, where they are. */
  readonly #down = new Map<number, Point>();
  #pan = false;
  #space = false;
  #frame = 0;
  readonly #stop = new AbortController();

  constructor(readonly options: CanvasOptions) {
    const { svg, board } = options;
    this.#inks = new Inks({
      board,
      slot: () => this.#top,
      make: async (what) => ((await options.run("make", what)) ? options.hand()?.rev : undefined),
    });
    const on = <K extends keyof SVGElementEventMap>(
      type: K,
      run: (e: SVGElementEventMap[K]) => void,
      more: AddEventListenerOptions = {},
    ) => svg.addEventListener(type, run, { signal: this.#stop.signal, ...more });
    on("pointerdown", (e) => this.#press(e));
    on("pointermove", (e) => this.#move(e));
    on("pointerup", (e) => this.#up(e));
    on("pointercancel", (e) => this.#up(e));
    on("dblclick", (e) => this.#deeper(e));
    on("wheel", (e) => this.#wheel(e), { passive: false });
    on("keydown", (e) => this.#key(e));
    on("keyup", (e) => this.#keyUp(e));
    on("blur", () => this.#spaced(false));
  }

  dispose(): void {
    this.#stop.abort();
    this.#typing?.remove();
    cancelAnimationFrame(this.#frame);
  }

  /** How the next thing made with the tool in the hand looks. */
  get next(): Style {
    return this.looks[writes(this.tool) ? this.tool : "shape"];
  }
  set next(style: Style) {
    this.looks = { ...this.looks, [writes(this.tool) ? this.tool : "shape"]: style };
  }
  /** What the page draws new is over all else. */
  get #top(): number {
    return Math.max(0, this.options.shared().slots - 1);
  }

  // ── where it looks ──────────────────────────────────────────────────────────────────────────

  get #size(): { width: number; height: number; left: number; top: number } {
    return this.options.svg.getBoundingClientRect();
  }
  /** The place of the drawing under a place of the screen. */
  #at(e: { clientX: number; clientY: number }): Point {
    const { left, top, width, height } = this.#size;
    const { x, y, zoom } = this.camera;
    return {
      x: x + (e.clientX - left - width / 2) / zoom,
      y: y + (e.clientY - top - height / 2) / zoom,
    };
  }
  /** What is seen of the drawing. */
  get seen(): Box {
    const { width, height } = this.#size;
    const { x, y, zoom } = this.camera;
    return {
      x: x - width / 2 / zoom,
      y: y - height / 2 / zoom,
      w: width / zoom,
      h: height / zoom,
    };
  }

  look(camera: Camera): void {
    const { zoom } = this.camera;
    this.camera = camera;
    this.options.board.look(camera);
    this.draw();
    if (Math.round(zoom * 100) !== Math.round(camera.zoom * 100)) this.options.changed();
  }
  /** The person goes there. */
  #go(camera: Camera): void {
    this.look(camera);
    this.options.going(camera);
  }

  fit(box: Box | null | undefined): Camera {
    const { width, height } = this.#size;
    if (!box) return { x: 0, y: 0, zoom: 1 };
    const room = (side: number) => Math.max(side - 2 * MARGIN, side / 2, 1);
    // a small drawing is not blown up
    const zoom = Math.min(room(width) / (box.w || 1), room(height) / (box.h || 1), 1);
    return { x: box.x + box.w / 2, y: box.y + box.h / 2, zoom: Math.max(LEAST, zoom) };
  }
  /** Where all of it is seen, its page too. */
  get all(): Camera {
    const { box, page } = this.options.shared();
    return this.fit(box && page ? joined([box, page]) : (box ?? page));
  }
  fitAll(): void {
    this.#go(this.all);
  }
  /** Nearer or farther; `to` stays where it is seen, else the middle. */
  zoomTo(zoom: number, to?: Point): void {
    const next = Math.min(MOST, Math.max(LEAST, zoom));
    const { x, y, zoom: was } = this.camera;
    const p = to ?? { x, y };
    this.#go({
      x: p.x - ((p.x - x) * was) / next,
      y: p.y - ((p.y - y) * was) / next,
      zoom: next,
    });
  }
  /** Goes to `box` when it is out of sight. */
  reveal(box: Box): void {
    const { x, y, w, h } = this.seen;
    const inSight = box.x < x + w && box.y < y + h && box.x + box.w > x && box.y + box.h > y;
    if (inSight) return;
    const { zoom } = this.fit(box);
    this.#go({
      x: box.x + box.w / 2,
      y: box.y + box.h / 2,
      zoom: Math.min(this.camera.zoom, zoom),
    });
  }

  // ── what is over the drawing ────────────────────────────────────────────────────────────────

  draw(): void {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#paint();
    });
  }

  #paint(): void {
    const { svg, board } = this.options;
    const drag = this.#drag;
    if (drag?.preview && drag.at && !drag.over) {
      drag.preview.move(drag.at, drag.keys);
      board.draw(drag.preview.live, drag.preview.scene, drag.preview.instead);
    }
    if (this.#wet) this.#inks.draw();
    this.#wet = false;
    if (drag?.other && drag.at && !drag.over && this.#goes(drag.other))
      this.#drawLine(drag, drag.at);
    const { width, height } = this.#size;
    const { x, y, zoom } = this.camera;
    const preview = (drag?.at && drag.preview) || this.#dropped;
    const selected = this.options.hand()?.selected;
    const m: Matrix = [zoom, 0, 0, zoom, width / 2 - x * zoom, height / 2 - y * zoom];
    this.#typing?.place(m);
    const makes =
      isMaker(this.tool) ||
      !!otherOf(this.tool) ||
      this.tool === "eraser" ||
      !!drag?.makes ||
      !!this.#typing;
    const grips = this.#grips(preview);
    const ends = preview ? preview.ends : selected?.ends;
    // a point of a file of shapes is as large however near it is
    const point = this.options.shared().shapes && selected?.one?.kind === "ellipse";
    let frame = preview?.frame ?? selected?.frame;
    if (point && frame && !preview) {
      const { box } = frame;
      const size = dotAt(zoom) / zoom;
      const [x, y] = [box.x + (box.w - size) / 2, box.y + (box.h - size) / 2];
      frame = { ...frame, box: { x, y, w: size, h: size } };
    }
    drawOver(svg, {
      m,
      width,
      height,
      page: this.options.shared().page,
      zero: !!selected?.ids.length && !drag,
      ...(!makes && { frame, ends }),
      ...(preview && { held: preview.held }),
      ...(grips && { grips }),
      ...(this.#cross && { cross: this.#onScreen(this.#cross) }),
      handles: !!selected?.ids.length && !selected.locked && !point && this.tool === "select",
      reach: coarse() ? 28 : 13,
      ...(drag?.at && preview && { lines: preview.lines, says: preview.says }),
      ...(drag?.empty &&
        !drag.other &&
        drag.at && { marquee: [drag.start, this.#onScreen(drag.at)] }),
    });
  }
  #onScreen({ x, y }: Point): Point {
    const { width, height } = this.#size;
    const { zoom } = this.camera;
    return {
      x: (x - this.camera.x) * zoom + width / 2,
      y: (y - this.camera.y) * zoom + height / 2,
    };
  }

  /** The points of the pen's path, or of the one that is open. */
  #grips(preview: Preview | undefined): Shown[] | undefined {
    if (this.#pen) {
      const { points } = this.#pen;
      return gripsOf([{ points }], SAME, [0, points.length - 1]);
    }
    const open = this.#open;
    if (!open || this.tool !== "select") return undefined;
    const one = preview?.one;
    if (one?.id === open.id)
      return gripsOf(one.props.pieces ?? [], preview?.scene.world(one) as Matrix, open.spot);
    const its = this.#opened;
    return its && gripsOf(its.pieces, its.m, open.spot);
  }
  /** The path whose points are shown, as the surface says it is. */
  get #opened(): { pieces: readonly Piece[]; m: Matrix } | undefined {
    const { ids, one, frame } = this.options.hand()?.selected ?? {};
    const pieces = one?.props?.pieces as Piece[] | undefined;
    return ids?.[0] === this.#open?.id && pieces && frame ? { pieces, m: frame.m } : undefined;
  }

  /** Whether the hand moves something: what stands beside it goes meanwhile. */
  get dragging(): boolean {
    return !!this.#drag?.at || !!this.#dropped;
  }

  // ── the pointer ─────────────────────────────────────────────────────────────────────────────

  take(tool: Tool): void {
    if (this.tool !== tool) {
      this.#penUp();
      this.#noInk();
      this.#cross = undefined;
      this.#open = undefined;
    }
    this.tool = tool;
    this.#cursor();
    this.draw();
    this.options.changed();
  }
  #cursor(): void {
    this.options.svg.style.cursor =
      this.tool === "hand" || this.#space
        ? "grab"
        : isMaker(this.tool) || otherOf(this.tool) || this.tool === "eraser"
          ? "crosshair"
          : "";
  }
  #spaced(on: boolean): void {
    if (this.#space === on) return;
    this.#space = on;
    this.#cursor();
  }

  #press(e: PointerEvent): void {
    if (e.button > 1 && e.button !== TAIL) return;
    const { svg } = this.options;
    const finger = e.pointerType === "touch";
    if (e.pointerType === "pen") this.#penSeen = true;
    // the hand that holds the pen lies on the screen
    if (finger && this.#penSeen && (this.#writes !== undefined || this.#rubs)) return;
    e.preventDefault();
    svg.focus({ preventScroll: true });
    svg.setPointerCapture?.(e.pointerId);
    this.#down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.#down.size > 1) {
      // two fingers move the view
      this.#cancel();
      this.#noInk();
      this.#pan = true;
      return;
    }
    const tail = e.button === TAIL;
    const writing = writes(this.tool) || this.tool === "eraser" || tail;
    const takes =
      (e.button === 0 || tail) &&
      (this.tool !== "hand" || tail) &&
      !this.#space &&
      !(finger && writing && this.#penSeen) &&
      !!this.options.hand();
    this.#pan = !takes;
    if (!takes) return;
    this.#cross = undefined;
    this.#ended = false;
    const from = this.#at(e);
    if (tail || this.tool === "eraser") {
      this.#rubs = { pointer: e.pointerId, n: ++this.#n, way: [from] };
      this.#rub();
      return;
    }
    if (writes(this.tool)) {
      this.#write(e.pointerId, this.#touch(e));
      return;
    }
    if (this.tool === "path") {
      this.#pulls = e.pointerId;
      this.#penDown(from, e.shiftKey);
      return;
    }
    const handle = (e.target as Element).getAttribute("data-handle") ?? undefined;
    this.#begin(e.pointerId, from, keysOf(e), { handle, touch: finger });
  }

  /** The hand comes down at `from`. */
  #begin(
    pointer: number,
    from: Point,
    keys: Keys,
    { handle, touch }: { handle?: string | undefined; touch?: boolean } = {},
  ): void {
    const makes = isMaker(this.tool) ? this.tool : undefined;
    const other = otherOf(this.tool);
    const spot = /^(?:point|in|out):(\d+):(\d+)$/.exec(handle ?? "");
    if (this.#open) this.#open.spot = spot ? [Number(spot[1]), Number(spot[2])] : undefined;
    const n = ++this.#n;
    const start = this.#onScreen(from);
    const on = {
      ...{ at: from, zoom: this.camera.zoom, seen: this.seen, keys },
      ...(makes ? { make: { kind: makes, style: this.#styleOf(makes) } } : { handle }),
    };
    const drag: Drag = {
      ...{ n, pointer, from, start, keys },
      ...(makes && { makes }),
      // a text's column is a box drawn here
      ...((makes === "text" || other) && { empty: true }),
      ...(other && { other }),
      asked:
        makes === "text" || other
          ? Promise.resolve()
          : this.options.run("press", { n, on }).then(async (taken) => {
              if (taken) await this.#lifted(drag);
              if (drag.preview || this.#drag !== drag) return;
              // a finger on nothing moves the view
              if (makes) this.#drag = undefined;
              else if (touch) {
                this.#drag = undefined;
                this.#pan = true;
              } else drag.empty = true;
              this.draw();
            }),
    };
    this.#drag = drag;
    this.draw();
  }

  // ── ink ─────────────────────────────────────────────────────────────────────────────────────

  #touch(e: PointerEvent): Touch {
    return { ...this.#at(e), ...(e.pointerType === "pen" && { p: e.pressure }) };
  }
  #write(pointer: number, touch: Touch): void {
    const { width: size = 4, ...style } = this.next;
    this.#writes = pointer;
    this.#inks.down(touch, { size, style, even: this.tool === "marker" }, this.camera.zoom);
    this.#wet = true;
    this.draw();
  }
  #written(): void {
    this.#writes = undefined;
    this.#wet = false;
    this.#inks.up();
  }
  /** What is being written or rubbed out stays as it was. */
  #noInk(): void {
    this.#writes = undefined;
    this.#wet = false;
    this.#inks.cancel();
    const rubs = this.#rubs;
    if (!rubs) return;
    this.#rubs = undefined;
    this.options.board.without();
  }
  /** Asks what the eraser came over since it was asked last. */
  #rub(): void {
    const rubs = this.#rubs;
    if (!rubs || rubs.asked || rubs.way.length < (rubs.begun ? 2 : 1)) return;
    const { n, way } = rubs;
    // the next part begins where this one ends
    rubs.way = way.slice(-1);
    rubs.begun = true;
    const by = RUBBER / this.camera.zoom;
    rubs.asked = this.options.run("rub", { n, way, by }).then(() => {
      rubs.asked = undefined;
      if (this.#rubs !== rubs) return;
      this.#rub();
    });
  }
  async #rubbed(at: Point): Promise<void> {
    const rubs = this.#rubs;
    if (!rubs) return;
    this.#rubs = undefined;
    const { board, run, hand } = this.options;
    await rubs.asked;
    const way = [...rubs.way, at];
    const taken = await run("rub", { n: rubs.n, way, by: RUBBER / this.camera.zoom, over: true });
    const rev = hand()?.rev;
    if (taken && rev !== undefined) await board.shown(rev);
    if (!this.#rubs) board.without();
  }

  #styleOf(kind: Maker, closed = false): Style {
    const { fill, stroke = "#1f2933", width = 2 } = this.looks.shape;
    // letters have the colour of lines
    if (kind === "text") return { fill: stroke === "none" ? "#1f2933" : stroke };
    const line = { stroke: stroke === "none" ? "#1f2933" : stroke, width: width || 2 };
    if (kind === "arrow" || (kind === "path" && !closed)) return line;
    return { ...(fill && { fill }), stroke, width };
  }

  /** What the press took, once its surface says it. */
  async #lifted(drag: Drag): Promise<void> {
    const lifted = this.options.hand()?.lifted;
    if (lifted?.n !== drag.n || drag.preview) return;
    const { nodes } = lifted;
    const its = "address" in nodes ? await this.options.read(nodes.address) : nodes;
    if (drag.over && !drag.at && !drag.makes) return;
    drag.preview = new Preview(lifted, its, this.options.shared().slots);
    this.draw();
  }

  /** The connection's surface says something new. */
  update(): void {
    const drag = this.#drag;
    const { lifted, selected } = this.options.hand() ?? {};
    if (this.#open && selected?.ids[0] !== this.#open.id) this.#open = undefined;
    if (drag?.preview && lifted?.n === drag.n && sameKeys(lifted.keys, drag.keys))
      drag.preview.reach(lifted.reach);
    const { rubbed } = this.options.hand() ?? {};
    if (this.#rubs && rubbed?.n === this.#rubs.n) this.options.board.without(...rubbed.ids);
    this.draw();
  }

  #move(e: PointerEvent): void {
    const was = this.#down.get(e.pointerId);
    if (this.#pen && !this.#pan) {
      const last = this.#pen.points.at(-1);
      const p = this.#at(e);
      const at = last && e.shiftKey ? straightened(last, p) : p;
      if (this.#pulls === undefined) this.#pen.next = at;
      // a click is no pull
      else if (last && Math.hypot(at.x - last.x, at.y - last.y) * this.camera.zoom > DRAG)
        this.#pen.pull(at);
      this.#drawPen();
      return;
    }
    if (!was) return;
    if (this.#writes === e.pointerId) {
      const all = e.getCoalescedEvents?.() ?? [];
      this.#inks.to((all.length ? all : [e]).map((each) => this.#touch(each)));
      this.#wet = true;
      this.draw();
      return;
    }
    if (this.#rubs?.pointer === e.pointerId) {
      this.#rubs.way.push(this.#at(e));
      this.#rub();
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    if (this.#pan) {
      this.#panned(e.pointerId, was, now);
      return;
    }
    const drag = this.#drag;
    if (drag?.pointer !== e.pointerId) return;
    const { left, top } = this.#size;
    const gone = Math.hypot(e.clientX - left - drag.start.x, e.clientY - top - drag.start.y);
    if (!drag.at && gone < DRAG) return;
    const first = !drag.at;
    drag.at = this.#at(e);
    this.#keyed(keysOf(e));
    if (first) this.options.changed();
    this.draw();
  }

  /** Other keys may reach other places. */
  #keyed(keys: Keys): void {
    const drag = this.#drag;
    if (!drag || drag.pointer === KEYS || sameKeys(drag.keys, keys)) return;
    drag.keys = keys;
    if (!drag.empty) void this.options.run("keys", { n: drag.n, keys });
    this.draw();
  }

  /** One finger moves the view, two turn it nearer and farther as well. */
  #panned(pointer: number, was: Point, now: Point): void {
    const other = [...this.#down].find(([id]) => id !== pointer)?.[1];
    this.#down.set(pointer, now);
    const { x, y, zoom } = this.camera;
    if (!other) {
      this.#go({ x: x - (now.x - was.x) / zoom, y: y - (now.y - was.y) / zoom, zoom });
      return;
    }
    const between = (a: Point, b: Point) => ({
      clientX: (a.x + b.x) / 2,
      clientY: (a.y + b.y) / 2,
    });
    const far = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
    const held = this.#at(between(was, other));
    const next = Math.min(MOST, Math.max(LEAST, (zoom * far(now)) / far(was)));
    const to = this.#at(between(now, other));
    this.#go({
      x: held.x - ((to.x - x) * zoom) / next,
      y: held.y - ((to.y - y) * zoom) / next,
      zoom: next,
    });
  }

  #up(e: PointerEvent): void {
    this.#down.delete(e.pointerId);
    if (this.#pulls === e.pointerId) this.#pulls = undefined;
    if (this.#pan) {
      if (!this.#down.size) this.#pan = false;
      return;
    }
    const gone = e.type === "pointercancel";
    if (this.#writes === e.pointerId) {
      if (gone) this.#noInk();
      else this.#written();
      return;
    }
    if (this.#rubs?.pointer === e.pointerId) {
      if (gone) this.#noInk();
      else void this.#rubbed(this.#at(e));
      return;
    }
    const drag = this.#drag;
    if (drag?.pointer !== e.pointerId) return;
    if (gone) this.#cancel();
    else {
      if (drag.at) drag.at = this.#at(e);
      void this.#drop(drag);
    }
  }

  async #drop(drag: Drag): Promise<void> {
    const { run, board, hand } = this.options;
    // the last place, as it is dropped
    if (drag.preview && drag.at) this.#paint();
    drag.over = true;
    await drag.asked;
    const { n, keys, preview, makes, from } = drag;
    let { at } = drag;
    if (makes) {
      if (this.tool === makes) this.take("select");
      // a click makes one of a usual size; an arrow has none
      if (!at && preview && makes !== "arrow") {
        const { zoom } = this.camera;
        at = { x: from.x + CLICKED.x / zoom, y: from.y + CLICKED.y / zoom };
      }
    }
    if (drag.other) {
      if (this.#drag === drag) this.#drag = undefined;
      const goes = this.#goes(drag.other);
      // who draws walls goes on: Escape takes the tool away
      if (at || !goes) {
        const { from, to } = this.#lineOf(drag, at ?? drag.from);
        const { x, y } = goes ? from : to;
        const props = goes
          ? { from: { x: 0, y: 0 }, to: { x: this.#short(to.x - x), y: this.#short(to.y - y) } }
          : {};
        const step = { do: "create", kind: drag.other, x, y, props };
        await this.#made("edit", { steps: [step], take: true });
      }
      this.options.changed();
      this.draw();
      return;
    }
    if (makes === "text") {
      if (this.#drag === drag) this.#drag = undefined;
      const wide = at ? Math.abs(at.x - from.x) : 0;
      const size = this.#short(LETTERS / this.camera.zoom);
      // a click is at the middle of the first line
      const top = at ? Math.min(from.y, at.y) : from.y - size * 0.65;
      const m = moved(this.#short(at ? Math.min(from.x, at.x) : from.x), this.#short(top));
      const props = { text: "", size, ...(wide && { w: this.#short(wide) }) };
      this.#type(props, m, this.#styleOf("text"));
      return;
    }
    if (drag.empty || !preview) {
      if (this.#drag === drag) this.#drag = undefined;
      const box = drag.empty &&
        at && {
          x: Math.min(drag.from.x, at.x),
          y: Math.min(drag.from.y, at.y),
          w: Math.abs(drag.from.x - at.x),
          h: Math.abs(drag.from.y - at.y),
        };
      if (box) await run("select", { box, more: !!keys.shift });
      this.options.changed();
      this.draw();
      return;
    }
    if (!at) {
      if (this.#drag === drag) this.#drag = undefined;
      await run("drop", { n });
      this.options.changed();
      return;
    }
    // the hand was faster than the answer
    preview.move(at, keys);
    board.draw(preview.live, preview.scene, preview.instead);
    if (this.#drag === drag) this.#drag = undefined;
    this.#dropped = preview;
    this.draw();
    const taken = await run("drop", { n, at, keys, way: preview.way });
    const dropped = hand()?.dropped;
    // what it became stays in sight until the tiles have it
    await this.#settled(preview, taken && dropped?.n === n ? dropped.rev : undefined);
  }

  async #settled(preview: Preview, rev?: number): Promise<void> {
    if (this.#drag?.preview) {
      // another is in the hand already, and is drawn in its place
      if (this.#dropped === preview) this.#dropped = undefined;
      return;
    }
    await this.options.board.settle(rev);
    if (this.#dropped === preview) this.#dropped = undefined;
    this.options.changed();
    this.draw();
  }

  /** As many digits as are seen. */
  #short(v: number): number {
    return Number(v.toFixed(Math.max(0, Math.ceil(1 + Math.log10(this.camera.zoom)))));
  }

  /** Whether it is made from one place to another. */
  #goes(other: string): boolean {
    const its = this.options.shared().kinds?.find(({ kind }) => kind === other);
    return its?.tool?.makes === "from-to";
  }
  /** From where to where a hand goes that makes one of another fragment; Shift keeps it straight. */
  #lineOf({ from, keys }: Drag, at: Point): { from: Point; to: Point } {
    const to = keys.shift ? straightened(from, at) : at;
    const short = ({ x, y }: Point) => ({ x: this.#short(x), y: this.#short(y) });
    return { from: short(from), to: short(to) };
  }
  #drawLine(drag: Drag, at: Point): void {
    const { from, to } = this.#lineOf(drag, at);
    const style = { stroke: "#2563eb", width: 2 / this.camera.zoom };
    this.#drawn({ kind: "path", m: SAME, style, props: { pieces: [{ points: [from, to] }] } });
  }

  // ── a path, point by point ──────────────────────────────────────────────────────────────────

  #penDown(p: Point, straight: boolean): void {
    this.#pen ??= new Pen();
    const last = this.#pen.points.at(-1);
    const at = last && straight ? straightened(last, p) : p;
    if (this.#pen.down(at, NEAR / this.camera.zoom)) {
      this.#ended = true;
      void this.#penDone();
    } else this.#drawPen();
  }
  #drawPen(): void {
    if (!this.#pen) return;
    const style = this.#styleOf("path", this.#pen.closed);
    const props = { pieces: this.#pen.pieces };
    this.#drawn({ kind: "path", m: SAME, style, props });
    this.draw();
  }
  /** Draws what is being made over all else. */
  #drawn(what: Pick<Node, "kind" | "m" | "props"> & { style: Style }): void {
    const node: Node = { ...what, id: "made", parent: null, order: "a0" };
    this.options.board.draw([{ id: node.id, slot: this.#top }], new Scene([node]), false);
  }
  /** The path is as it should be. */
  async #penDone(): Promise<void> {
    const pen = this.#pen;
    if (!pen) return;
    pen.next = undefined;
    this.#drawPen();
    const { made } = pen;
    this.#pen = undefined;
    this.take("select");
    if (!made) {
      await this.options.board.settle();
      return;
    }
    const style = this.#styleOf("path", pen.closed);
    await this.#made("make", { kind: "path", style, ...made });
  }
  /** Nothing is made of it. */
  #penUp(): void {
    if (!this.#pen) return;
    this.#pen = undefined;
    void this.options.board.settle();
  }
  /** Runs what changes the drawing; what the page drew of it stays until the tiles have it. */
  async #made(action: string, context: object): Promise<void> {
    const taken = await this.options.run(action, context);
    if (!this.#drag?.preview && !this.#pen)
      await this.options.board.settle(taken ? this.options.hand()?.rev : undefined);
  }

  // ── a text in its place ─────────────────────────────────────────────────────────────────────

  /** A new one at `m`, or the one that is there. */
  #type(props: TextProps, m: Matrix, style?: Style, id?: string): void {
    const { svg, board, label } = this.options;
    const within = svg.parentElement;
    if (!within) return;
    this.#typing?.end();
    const typing = new Typing(within, {
      ...{ props, m, style, label: label() },
      typed: (props) => this.#drawn({ kind: "text", m, props, style: style ?? {} }),
      done: (text) => void written(text),
    });
    const written = async (text: string) => {
      const blank = !text.trim();
      if (id !== undefined && text !== props.text)
        await this.#made("edit", {
          steps: [blank ? { do: "remove", ids: [id] } : { do: "set", ids: [id], props: { text } }],
        });
      else if (id === undefined && !blank)
        await this.#made("make", { kind: "text", style, m, props: { ...props, text } });
      else await board.settle();
      typing.remove();
      if (this.#typing === typing) {
        this.#typing = undefined;
        board.without();
        if (document.activeElement === document.body) svg.focus({ preventScroll: true });
      }
      this.options.changed();
      this.draw();
    };
    this.#typing = typing;
    board.without(...(id === undefined ? [] : [id]));
    this.#paint();
    typing.focus();
    this.options.changed();
  }
  /** Goes into what is selected alone: the words of a text, the points of a path. */
  #into(): boolean {
    const { ids, one, frame, locked, style } = this.options.hand()?.selected ?? {};
    const id = ids?.[0];
    if (!id || !one?.props || !frame || locked) return false;
    if (one.kind === "text") this.#type(one.props as unknown as TextProps, frame.m, style, id);
    else if (one.kind === "path") this.#open = { id };
    else return false;
    this.draw();
    return true;
  }

  // ── the points of a path that is there ──────────────────────────────────────────────────────

  #reshape(pieces: readonly Piece[]): void {
    const open = this.#open;
    if (!open) return;
    const step = pieces.length
      ? { do: "set", ids: [open.id], props: { pieces } }
      : { do: "remove", ids: [open.id] };
    void this.options.run("edit", { steps: [step] });
  }
  /** On a point it becomes a curve or a corner; on the line there is a point more. */
  #reshaped(p: Point): boolean {
    const open = this.#open;
    const its = this.#opened;
    if (!open || !its) return false;
    const near = NEAR / this.camera.zoom;
    const on = gripsOf(its.pieces, its.m).find(
      ({ at }) => Math.hypot(at.x - p.x, at.y - p.y) <= near,
    );
    if (on) {
      const [, piece, point] = on.id.split(":").map(Number) as [number, number, number];
      open.spot = [piece, point];
      this.#reshape(rounded(its.pieces, open.spot));
      return true;
    }
    const own = at(inverse(its.m), p.x, p.y);
    const scale = Math.hypot(its.m[0], its.m[1]) || 1;
    const made = pointed(its.pieces, own, near / scale);
    if (!made) return false;
    open.spot = made.spot;
    this.#reshape(made.pieces);
    return true;
  }
  /** Takes the point away that is picked, or else what is selected. */
  remove(): void {
    const selected = this.options.hand()?.selected;
    const its = this.#opened;
    if (this.#open?.spot && its) {
      const { spot } = this.#open;
      this.#open.spot = undefined;
      this.#reshape(without(its.pieces, spot));
    } else if (selected?.ids.length && !selected.locked)
      void this.options.run("edit", { steps: [{ do: "remove", ids: selected.ids }] });
  }

  /** Nothing of the drag is made. */
  #cancel(): void {
    const drag = this.#drag;
    if (!drag) return;
    this.#drag = undefined;
    drag.over = true;
    void drag.asked.then(() => this.options.run("drop", { n: drag.n }));
    if (drag.preview || drag.other) void this.options.board.settle();
    this.options.changed();
    this.draw();
  }

  /** Goes into what is under the pointer: a group, and then what is in it, the words of a text, the
   * points of a path. What the first click took may not be known here yet. */
  async #deeper(e: MouseEvent): Promise<void> {
    const { hand, run } = this.options;
    if (this.tool !== "select" || !hand() || this.#ended) return;
    const p = this.#at(e);
    if (this.#open && this.#reshaped(p)) return;
    await this.#drag?.asked;
    const was = hand()?.selected?.ids[0];
    await run("enter", { at: p, zoom: this.camera.zoom });
    if (was !== undefined && hand()?.selected?.ids[0] === was) this.#into();
  }

  // ── the wheel and the keys ──────────────────────────────────────────────────────────────────

  #wheel(e: WheelEvent): void {
    e.preventDefault();
    const { x, y, zoom } = this.camera;
    const line = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) {
      const by = Math.max(-60, Math.min(60, e.deltaY * line));
      this.zoomTo(zoom * Math.exp(-by * 0.008), this.#at(e));
      return;
    }
    // a wheel that goes one way only goes across with Shift
    const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
    this.#go({ x: x + (dx * line) / zoom, y: y + (dy * line) / zoom, zoom });
  }

  #key(e: KeyboardEvent): void {
    this.#keyed(keysOf(e));
    const { hand, run } = this.options;
    const own = hand();
    const selected = own?.selected;
    const by = e.shiftKey ? 10 : 1;
    const step = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    }[e.key];
    const ctrl = e.ctrlKey || e.metaKey;
    const makes = (isMaker(this.tool) || !!otherOf(this.tool)) && !!own && !ctrl;
    if (e.key === " ") this.#spaced(true);
    else if (makes && (step || e.key === "Enter")) this.#byKey(step, keysOf(e));
    else if (e.key === "Backspace" && this.#pen) {
      if (this.#pen.back()) this.#drawPen();
      else this.#penUp();
      this.draw();
    } else if (ctrl && e.key.toLowerCase() === "a" && own)
      void run("select", { ids: (own.list?.parts ?? []).map((p) => p.id) });
    else if (ctrl || e.altKey) return;
    else if (e.key === "Escape") {
      if (this.#drag) this.#cancel();
      else if (this.#writes !== undefined || this.#rubs) this.#noInk();
      else if (this.#pen) {
        this.#penUp();
        this.draw();
      } else if (this.#open) {
        this.#open = undefined;
        this.draw();
      } else if (this.tool !== "select") this.take("select");
      else if (own?.inGroup) void run("select", { ids: [own.inGroup], out: true });
      else if (selected?.ids.length) void run("select", { ids: [] });
      else return;
    } else if (e.key === "Enter") {
      if (!this.#into()) return;
    } else if (e.key === "Tab" && this.#open && this.#opened) {
      this.#pick(e.shiftKey ? -1 : 1);
    } else if (step && this.#open?.spot && this.#opened) {
      const { pieces, m } = this.#opened;
      const back = inverse(m);
      const [dx = 0, dy = 0] = step;
      const by = [back[0] * dx + back[2] * dy, back[1] * dx + back[3] * dy] as const;
      this.#reshape(gripMoved(pieces, "point", this.#open.spot, by));
    } else if (step && selected?.ids.length && !selected.locked)
      void run("edit", { steps: [{ do: "transform", ids: selected.ids, move: step }] });
    else if (step) {
      const { x, y, zoom } = this.camera;
      const [dx = 0, dy = 0] = step;
      this.#go({ x: x + (dx * 40) / zoom, y: y + (dy * 40) / zoom, zoom });
    } else if (e.key === "Backspace" && selected?.ids.length) this.remove();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  /** The next point of the path that is open, or the one before. */
  #pick(by: number): void {
    const open = this.#open;
    const all = (this.#opened?.pieces ?? []).flatMap(({ points }, i) =>
      points.map((_, j): Spot => [i, j]),
    );
    if (!open || !all.length) return;
    const now = all.findIndex(([i, j]) => i === open.spot?.[0] && j === open.spot[1]);
    open.spot = all.at(now < 0 ? (by > 0 ? 0 : -1) : (now + by) % all.length);
    this.draw();
  }
  /** What the pointer does with a tool that makes something, by keys: the arrows move a cross, and
   * Enter presses there and lets go. */
  #byKey(step: number[] | undefined, keys: Keys): void {
    const { x, y, zoom } = this.camera;
    const drag = this.#drag;
    if (!this.#cross) this.#cross = { x, y };
    else if (step) {
      const [dx = 0, dy = 0] = step;
      this.#cross = {
        x: this.#cross.x + (dx * 10) / zoom,
        y: this.#cross.y + (dy * 10) / zoom,
      };
    }
    const cross = this.#cross;
    if (step) {
      if (drag) drag.at = cross;
      if (this.#writes === KEYS) {
        this.#inks.to([cross]);
        this.#wet = true;
      }
      if (this.#pen) {
        this.#pen.next = cross;
        this.#drawPen();
      }
      this.draw();
    } else if (writes(this.tool)) {
      if (this.#writes === KEYS) this.#written();
      else this.#write(KEYS, cross);
    } else if (this.tool === "path") this.#penDown(cross, false);
    else if (!drag) {
      // Shift moves the cross farther, and says nothing of the shape
      this.#begin(KEYS, cross, { ...keys, shift: false });
      if (this.tool === "text" && this.#drag) void this.#drop(this.#drag);
    } else void this.#drop(drag);
    this.draw();
  }
  #keyUp(e: KeyboardEvent): void {
    if (e.key === " ") this.#spaced(false);
    this.#keyed(keysOf(e));
  }
}
