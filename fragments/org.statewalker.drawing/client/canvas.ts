// The hand on the drawing: what a pointer, the wheel and the keys do. What is taken and where it can
// go is asked of the runtime (src/views.ts); what is seen meanwhile is drawn here, so nothing waits
// for an answer while the hand moves.

import type { Keys } from "../src/model/gestures.js";
import type { Box, Point } from "../src/model/matrix.js";
import type { Node } from "../src/model/scene.js";
import type { Camera, EditorModel, HandModel } from "../src/views.js";
import type { Board } from "./board.js";
import { drawOver } from "./overlay.js";
import { Preview } from "./preview.js";

/** What the pointer does: it takes and moves objects, or it moves the view. */
export type Tool = "select" | "hand";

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
  /** It took nothing: a box to select with. */
  empty?: boolean;
  over?: boolean;
}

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
    const { svg } = options;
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
    cancelAnimationFrame(this.#frame);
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
  fitAll(): void {
    this.#go(this.fit(this.options.shared().box));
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
    const { width, height } = this.#size;
    const { x, y, zoom } = this.camera;
    const preview = (drag?.at && drag.preview) || this.#dropped;
    const selected = this.options.hand()?.selected;
    drawOver(svg, {
      m: [zoom, 0, 0, zoom, width / 2 - x * zoom, height / 2 - y * zoom],
      width,
      height,
      frame: preview?.frame ?? selected?.frame,
      handles: !!selected?.ids.length && !selected.locked && this.tool === "select",
      reach: coarse() ? 28 : 13,
      ...(drag?.at && preview && { lines: preview.lines, says: preview.says }),
      ...(drag?.empty && drag.at && { marquee: [drag.start, this.#onScreen(drag.at)] }),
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

  /** Whether the hand moves something: what stands beside it goes meanwhile. */
  get dragging(): boolean {
    return !!this.#drag?.at || !!this.#dropped;
  }

  // ── the pointer ─────────────────────────────────────────────────────────────────────────────

  take(tool: Tool): void {
    this.tool = tool;
    this.#cursor();
    this.draw();
    this.options.changed();
  }
  #cursor(): void {
    this.options.svg.style.cursor = this.tool === "hand" || this.#space ? "grab" : "";
  }
  #spaced(on: boolean): void {
    if (this.#space === on) return;
    this.#space = on;
    this.#cursor();
  }

  #press(e: PointerEvent): void {
    if (e.button > 1) return;
    const { svg } = this.options;
    e.preventDefault();
    svg.focus({ preventScroll: true });
    svg.setPointerCapture?.(e.pointerId);
    this.#down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.#down.size > 1) {
      // two fingers move the view
      this.#cancel();
      this.#pan = true;
      return;
    }
    const takes = e.button === 0 && this.tool === "select" && !this.#space && !!this.options.hand();
    this.#pan = !takes;
    if (!takes) return;
    const from = this.#at(e);
    const handle = (e.target as Element).getAttribute("data-handle") ?? undefined;
    const keys = keysOf(e);
    const n = ++this.#n;
    const { left, top } = this.#size;
    const on = { at: from, zoom: this.camera.zoom, seen: this.seen, handle, keys };
    const touch = e.pointerType === "touch";
    const drag: Drag = {
      n,
      pointer: e.pointerId,
      from,
      start: { x: e.clientX - left, y: e.clientY - top },
      keys,
      asked: this.options.run("press", { n, on }).then(async (taken) => {
        if (taken) await this.#lifted(drag);
        if (drag.preview || this.#drag !== drag) return;
        // a finger on nothing moves the view
        if (touch) {
          this.#drag = undefined;
          this.#pan = true;
        } else drag.empty = true;
        this.draw();
      }),
    };
    this.#drag = drag;
  }

  /** What the press took, once its surface says it. */
  async #lifted(drag: Drag): Promise<void> {
    const lifted = this.options.hand()?.lifted;
    if (lifted?.n !== drag.n || drag.preview) return;
    const { nodes } = lifted;
    const its = "address" in nodes ? await this.options.read(nodes.address) : nodes;
    if (drag.over && !drag.at) return;
    drag.preview = new Preview(lifted, its, this.options.shared().slots);
    this.draw();
  }

  /** The connection's surface says something new. */
  update(): void {
    const drag = this.#drag;
    const lifted = this.options.hand()?.lifted;
    if (drag?.preview && lifted?.n === drag.n && sameKeys(lifted.keys, drag.keys))
      drag.preview.reach(lifted.reach);
    this.draw();
  }

  #move(e: PointerEvent): void {
    const was = this.#down.get(e.pointerId);
    if (!was) return;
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
    if (!drag || sameKeys(drag.keys, keys)) return;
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
    if (this.#pan) {
      if (!this.#down.size) this.#pan = false;
      return;
    }
    const drag = this.#drag;
    if (drag?.pointer !== e.pointerId) return;
    if (e.type === "pointercancel") this.#cancel();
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
    const { n, at, keys, preview } = drag;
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

  /** Nothing of the drag is made. */
  #cancel(): void {
    const drag = this.#drag;
    if (!drag) return;
    this.#drag = undefined;
    drag.over = true;
    void drag.asked.then(() => this.options.run("drop", { n: drag.n }));
    if (drag.preview) void this.options.board.settle();
    this.options.changed();
    this.draw();
  }

  /** Goes into the group under the pointer, if it is one: what the first click took may not be
   * known here yet. */
  #deeper(e: MouseEvent): void {
    const { hand, run } = this.options;
    if (this.tool !== "select" || !hand()) return;
    void run("enter", { at: this.#at(e), zoom: this.camera.zoom });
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
    if (e.key === " ") this.#spaced(true);
    else if (ctrl && e.key.toLowerCase() === "a" && own)
      void run("select", { ids: (own.list?.parts ?? []).map((p) => p.id) });
    else if (ctrl || e.altKey) return;
    else if (e.key === "Escape") {
      if (this.#drag) this.#cancel();
      else if (this.tool !== "select") this.take("select");
      else if (own?.inGroup) void run("select", { ids: [own.inGroup], out: true });
      else if (selected?.ids.length) void run("select", { ids: [] });
      else return;
    } else if (step && selected?.ids.length && !selected.locked)
      void run("edit", { steps: [{ do: "transform", ids: selected.ids, move: step }] });
    else if (step) {
      const { x, y, zoom } = this.camera;
      const [dx = 0, dy = 0] = step;
      this.#go({ x: x + (dx * 40) / zoom, y: y + (dy * 40) / zoom, zoom });
    } else if (e.key === "Backspace" && selected?.ids.length && !selected.locked)
      void run("edit", { steps: [{ do: "remove", ids: selected.ids }] });
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  #keyUp(e: KeyboardEvent): void {
    if (e.key === " ") this.#spaced(false);
    this.#keyed(keysOf(e));
  }
}
