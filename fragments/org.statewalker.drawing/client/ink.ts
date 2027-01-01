// Ink under a pen: drawn here as it comes, and told when the pen goes up. A hand that writes doesn't
// wait, so each stroke is drawn here until the tiles have it, however many come meanwhile. The eraser
// takes strokes away whole, all that it came over as one change.

import { type Ink, inkOf, type Touch } from "../src/model/ink.js";
import { type Matrix, moved, type Point } from "../src/model/matrix.js";
import { type Node, newId, Scene, type Style } from "../src/model/scene.js";
import type { Board } from "./board.js";

export interface Nib {
  /** In pixels where it writes. */
  size: number;
  /** A highlighter: as thick everywhere. */
  even?: boolean;
  style: Style;
}
/** Nearer than this to the last one, in pixels, a point says nothing new. */
const STEP = 1;
/** As thick as it was chosen near to the usual zoom, so that the lines of a page match; as thick on
 * the screen where it is far from it. */
export const scaleAt = (zoom: number) => (zoom > 2 ? zoom / 2 : zoom < 0.5 ? zoom * 2 : 1);

interface Stroke {
  node: Node;
  /** The change that it is. */
  rev?: number | undefined;
}

export interface InkOptions {
  board: Board;
  /** The slot that is over all others. */
  slot(): number;
  /** Makes it: the change that it is, or undefined when it was refused. */
  make(what: { kind: "ink"; m: Matrix; style: Style; props: Ink }): Promise<number | undefined>;
}

export class Inks {
  #way: Touch[] = [];
  #now: { nib: Nib; zoom: number; id: string } | undefined;
  #strokes: Stroke[] = [];
  /** What is told is told in its order. */
  #told: Promise<unknown> = Promise.resolve();

  constructor(readonly options: InkOptions) {}

  get writing(): boolean {
    return !!this.#now;
  }
  /** Whether anything of it is drawn here. */
  get busy(): boolean {
    return this.writing || this.#strokes.length > 0;
  }

  down(touch: Touch, nib: Nib, zoom: number): void {
    this.#now = { nib, zoom, id: newId() };
    this.#way = [touch];
  }
  to(touches: readonly Touch[]): void {
    const { zoom = 1 } = this.#now ?? {};
    for (const touch of touches) {
      const last = this.#way.at(-1) as Point | undefined;
      if (!last || Math.hypot(touch.x - last.x, touch.y - last.y) * zoom >= STEP)
        this.#way.push(touch);
    }
  }
  #written(): Node | undefined {
    const first = this.#way[0];
    if (!this.#now || !first) return undefined;
    const { nib, zoom, id } = this.#now;
    // a tenth of a pixel where it is written
    const fine = 10 * 2 ** Math.max(0, Math.ceil(Math.log2(zoom)));
    const size = Number((nib.size / scaleAt(zoom)).toPrecision(4));
    const short = (v: number) => Math.round(v * fine) / fine;
    return {
      id,
      kind: "ink",
      parent: null,
      order: "a0",
      m: moved(short(first.x), short(first.y)),
      style: nib.style,
      props: inkOf(this.#way, size, { fine, ...(nib.even && { even: true }) }),
    };
  }
  draw(): void {
    const now = this.#written();
    const nodes = [...this.#strokes.map((s) => s.node), ...(now ? [now] : [])];
    const slot = this.options.slot();
    this.options.board.draw(
      nodes.map(({ id }) => ({ id, slot })),
      new Scene(nodes),
      false,
    );
  }
  /** The pen goes up. */
  up(): void {
    const node = this.#written();
    this.#now = undefined;
    this.#way = [];
    if (!node) return;
    const stroke: Stroke = { node };
    this.#strokes.push(stroke);
    this.draw();
    const { m, style = {}, props } = node;
    const told = this.#told.then(() => this.options.make({ kind: "ink", m, style, props }));
    this.#told = told.catch(() => {});
    void told.catch(() => undefined).then((rev) => this.#made(stroke, rev));
  }
  async #made(stroke: Stroke, rev: number | undefined): Promise<void> {
    stroke.rev = rev;
    if (rev === undefined) this.#strokes = this.#strokes.filter((s) => s !== stroke);
    else {
      await this.options.board.shown(rev);
      this.#strokes = this.#strokes.filter((s) => s.rev === undefined || s.rev > rev);
    }
    if (this.busy) this.draw();
    else void this.options.board.settle();
  }
  /** Nothing is made of what is being written. */
  cancel(): void {
    if (!this.#now) return;
    this.#now = undefined;
    this.#way = [];
    if (this.busy) this.draw();
    else void this.options.board.settle();
  }
}
