// The model: a flat table of objects. It knows no renderer, no page and no kind of object.

import { generateKeyBetween } from "fractional-indexing";
import type { DrawnPart } from "../api.js";
import { type Box, type Matrix, SAME, times } from "./matrix.js";

export interface Style {
  fill?: string;
  stroke?: string;
  /** Of its line. */
  width?: number;
  opacity?: number;
  dash?: number[];
}

/** An object. `props` belongs to its kind; everything else is the same for all. */
export interface Node {
  id: string;
  kind: string;
  /** The group or layer it is in; null at the top. */
  parent: string | null;
  /** Its place among those of its parent, from the bottom to the top: texts that sort. */
  order: string;
  /** Its place in its parent: any affine transform, so it may be skewed too. */
  m: Matrix;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  style?: Style;
  // biome-ignore lint/suspicious/noExplicitAny: what it holds is its kind's own matter
  props: any;
  /** What one of another fragment's kind looks like, as that fragment said (`ObjectKinds`). */
  drawn?: DrawnPart[];
}

export interface Change {
  id: string;
  before?: Node;
  after?: Node;
}

/** An id no other object has. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

/** In so many others an object is at the most. */
const DEEPEST = 500;

const inOrder = (a: Node, b: Node) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : 1;

export class Scene {
  readonly nodes = new Map<string, Node>();
  /** Those in each parent, and in their order once somebody asked. */
  #in = new Map<string | null, Set<string>>();
  #sorted = new Map<string | null, Node[]>();
  /** Where those are that arrows follow (kinds.ts), until something changes. */
  readonly boxes = new Map<string, Box | undefined>();
  /** The kinds that other fragments add, which an object may be made of here. */
  others: ReadonlySet<string> = new Set();
  /** What changes now, by id. */
  #open: Map<string, Change> | undefined;

  constructor(nodes: Iterable<Node> = []) {
    for (const node of nodes) this.#set(node);
    this.#mend();
  }

  get(id: string | null | undefined): Node | undefined {
    return id ? this.nodes.get(id) : undefined;
  }

  /** Those in `parent`, from the bottom to the top. */
  children(parent: string | null): readonly Node[] {
    let sorted = this.#sorted.get(parent);
    if (!sorted) {
      const ids = this.#in.get(parent) ?? [];
      sorted = Array.from(ids, (id) => this.nodes.get(id) as Node).sort(inOrder);
      this.#sorted.set(parent, sorted);
    }
    return sorted;
  }

  /** All that is in `id`, each before what is in it, from the bottom to the top. */
  *under(id: string | null): Generator<Node> {
    for (const child of this.children(id)) {
      yield child;
      yield* this.under(child.id);
    }
  }

  /** It and those it is in, from the inside out. */
  *chain(node: Node | undefined): Generator<Node> {
    for (let n = node; n; n = this.get(n.parent)) yield n;
  }

  /** Where it is in the drawing. */
  world(node: Node | undefined): Matrix {
    let m = SAME;
    for (const n of this.chain(node)) m = times(n.m, m);
    return m;
  }

  /** Whether it, or what it is in, is so. */
  is(what: "hidden" | "locked", node: Node | undefined): boolean {
    for (const n of this.chain(node)) if (n[what]) return true;
    return false;
  }

  /** An order right above `below` in `parent`; on top of all without one. */
  above(parent: string | null, below?: string): string {
    const all = this.children(parent);
    const i = below ? all.findIndex((n) => n.id === below) : all.length - 1;
    return between(all[i]?.order, all[i + 1]?.order);
  }
  /** An order right under `top` in `parent`. */
  beneath(parent: string | null, top: string): string {
    const all = this.children(parent);
    const i = all.findIndex((n) => n.id === top);
    return between(all[i - 1]?.order, all[i]?.order);
  }

  /** It was there all the time, and is known only now: that is no change. */
  bring(node: Node): void {
    if (!this.nodes.has(node.id)) this.#set(node);
  }
  put(node: Node): void {
    this.#record(node.id, node);
    this.#set(node);
  }
  patch(id: string, part: Partial<Node>): void {
    const was = this.nodes.get(id);
    if (was) this.put({ ...was, ...part });
  }
  /** Takes it out with all that is in it. */
  remove(id: string): void {
    const own = this.nodes.get(id);
    if (!own) return;
    for (const node of [...this.under(id)].reverse().concat(own)) {
      this.#record(node.id, undefined);
      this.#drop(node);
    }
  }

  /** What `work` changes, each object once; if it throws, nothing. */
  change(work: () => void): Change[] {
    if (this.#open) throw new Error("A change is being made");
    const open = new Map<string, Change>();
    this.#open = open;
    try {
      work();
    } catch (e) {
      this.#open = undefined;
      for (const { id, before } of open.values()) {
        const now = this.nodes.get(id);
        if (now) this.#drop(now);
        if (before) this.#set(before);
      }
      throw e;
    }
    this.#open = undefined;
    return [...open.values()].filter((c) => c.before !== c.after);
  }

  #record(id: string, after: Node | undefined): void {
    if (!this.#open) return;
    const was = this.#open.get(id);
    const before = was ? was.before : this.nodes.get(id);
    this.#open.set(id, { id, ...(before && { before }), ...(after && { after }) });
  }

  #set(node: Node): void {
    this.boxes.clear();
    const was = this.nodes.get(node.id);
    this.nodes.set(node.id, node);
    if (was && was.parent !== node.parent) {
      this.#in.get(was.parent)?.delete(node.id);
      this.#sorted.delete(was.parent);
    }
    const its = this.#in.get(node.parent) ?? new Set();
    this.#in.set(node.parent, its);
    const fresh = !its.has(node.id);
    its.add(node.id);
    const sorted = this.#sorted.get(node.parent);
    if (!sorted) return;
    const last = sorted.at(-1);
    if (fresh && (!last || inOrder(last, node) < 0)) sorted.push(node);
    else this.#sorted.delete(node.parent);
  }
  #drop(node: Node): void {
    this.boxes.clear();
    this.nodes.delete(node.id);
    this.#in.get(node.parent)?.delete(node.id);
    this.#sorted.delete(node.parent);
  }

  /** What a file written elsewhere may say: an object in one that is not there, two in each other, or
   * more in each other than can be worked through. Such ones are shown at the top. */
  #mend(): void {
    /** In how many others each is. */
    const deep = new Map<string, number>();
    for (const node of this.nodes.values()) {
      const way = new Map<string, Node>();
      let n: Node | undefined = node;
      while (n && !deep.has(n.id) && !way.has(n.id)) {
        way.set(n.id, n);
        n = this.get(n.parent);
      }
      // one of a ring, or the last before one that is not there, begins anew
      let depth = n && !way.has(n.id) ? (deep.get(n.id) as number) + 1 : 0;
      for (const own of [...way.values()].reverse()) {
        if (depth > DEEPEST) depth = 0;
        if (!depth && own.parent !== null) this.#set({ ...own, parent: null });
        deep.set(own.id, depth++);
      }
    }
  }
}

/** An order between two; when what was written elsewhere leaves no place there, above the first. */
function between(low: string | undefined, high: string | undefined): string {
  try {
    return generateKeyBetween(low ?? null, high ?? null);
  } catch {
    try {
      return generateKeyBetween(low ?? null, null);
    } catch {
      return `${low ?? ""}V`;
    }
  }
}
