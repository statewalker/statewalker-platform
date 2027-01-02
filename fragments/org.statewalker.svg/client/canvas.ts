// A drawing on the screen. The file is drawn in a frame of its own, without scripts and with nothing
// loaded from elsewhere: an SVG file may hold both. Over it lies what the hand touches: the frame
// gets no pointer and no key.

import { type Matrix, type Point, readTransform, through, undone } from "../src/matrix.js";
import {
  around,
  type Box,
  cornersOf,
  inStyle,
  isLayer,
  isLocked,
  type Page,
  pageOf,
} from "../src/shapes.js";
import { attribute, type Part, readParts } from "../src/source.js";

const FRAME = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"><style>html,body{margin:0;overflow:hidden;background:#fff}svg{display:block}</style></head><body></body></html>`;

const SVG = "http://www.w3.org/2000/svg";
/** How near to a thin line a click is on it. */
const NEAR = [0, -3, 3];

const matrixOf = (node: SVGGraphicsElement): Matrix | undefined => {
  const m = node.getScreenCTM?.();
  return m ? [m.a, m.b, m.c, m.d, m.e, m.f] : undefined;
};

/** A computed value as a file would say it. */
const plain = (value: string): string => {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
  if (rgb)
    return `#${rgb
      .slice(1)
      .map((n) => Number(n).toString(16).padStart(2, "0"))
      .join("")}`;
  return value.replace(/^([\d.]+)px$/, "$1");
};

export class Canvas {
  /** What scrolls. */
  readonly element = document.createElement("div");
  /** The page of the drawing, at its size on the screen. */
  readonly sheet = document.createElement("div");
  /** What the pointer and the keys act on, and what is drawn over the file: the selection. */
  readonly over = document.createElementNS(SVG, "svg");
  readonly #frame = document.createElement("iframe");
  #text = "";
  #parts: readonly Part[] = [];
  #nodes: readonly Element[] = [];
  #scale = 1;
  #page: Page = { x: 0, y: 0, width: 0, height: 0, shownWidth: 0, shownHeight: 0 };

  constructor(
    label: string,
    /** The file is drawn anew. */
    readonly drawn: () => void,
  ) {
    this.element.className = "sw-svg-room relative min-h-0 flex-1 overflow-auto bg-muted/40 p-4";
    this.sheet.className = "relative mx-auto shadow-sm outline outline-border";
    this.#frame.className = "block size-full border-0";
    this.#frame.tabIndex = -1;
    this.#frame.title = label;
    this.#frame.setAttribute("aria-hidden", "true");
    // without scripts; its document is still this page's to measure
    this.#frame.setAttribute("sandbox", "allow-same-origin");
    this.#frame.srcdoc = FRAME;
    // again when its tab is docked elsewhere: a frame that moves starts anew
    this.#frame.addEventListener("load", () => this.#draw());
    this.over.setAttribute("class", "absolute inset-0 size-full overflow-visible outline-none");
    this.over.setAttribute("tabindex", "0");
    this.over.setAttribute("role", "application");
    this.over.setAttribute("aria-label", label);
    this.over.style.touchAction = "none";
    this.sheet.append(this.#frame, this.over);
    this.element.append(this.sheet);
  }

  /** Draws `text`; false when it is no SVG file that can be read. */
  show(text: string): boolean {
    this.#text = text;
    const parts = readParts(text);
    this.#parts = parts?.[0]?.name === "svg" ? parts : [];
    const [root] = this.#parts;
    if (root) this.#page = pageOf(root);
    return this.#draw() !== false;
  }

  /** The page of the drawing. */
  get page(): Page {
    return this.#page;
  }

  zoom(scale: number): void {
    this.#scale = scale;
    this.#size();
    this.drawn();
  }

  /** The scale at which all of the page is seen. */
  fit(): number {
    const { clientWidth, clientHeight } = this.element;
    const room = (all: number, own: number) => Math.max(all - 34, 40) / own;
    if (!clientWidth || !clientHeight) return 1;
    return Math.min(
      room(clientWidth, this.#page.shownWidth),
      room(clientHeight, this.#page.shownHeight),
    );
  }

  #size(): void {
    const width = this.#page.shownWidth * this.#scale;
    const height = this.#page.shownHeight * this.#scale;
    this.sheet.style.width = `${width}px`;
    this.sheet.style.height = `${height}px`;
    const root = this.#nodes[0];
    root?.setAttribute("width", String(width));
    root?.setAttribute("height", String(height));
  }

  /** Undefined while the frame isn't there yet; false when the text can't be drawn. */
  #draw(): boolean | undefined {
    const frame = this.#frame.contentDocument;
    const [root] = this.#parts;
    if (!root) {
      this.#nodes = [];
      return false;
    }
    const read = new DOMParser().parseFromString(this.#text, "image/svg+xml");
    if (read.querySelector("parsererror")) return false;
    const nodes = [read.documentElement, ...read.documentElement.querySelectorAll("*")];
    const same =
      nodes.length === this.#parts.length &&
      nodes.every((node, i) => node.localName === this.#parts[i]?.name);
    if (!same) return false;
    if (!frame?.head?.querySelector("meta[http-equiv]")) return undefined;
    const drawn = frame.importNode(read.documentElement, true);
    if (!attribute(root, "viewBox")) {
      const { width, height } = this.#page;
      drawn.setAttribute("viewBox", `0 0 ${width} ${height}`);
    }
    frame.body.replaceChildren(drawn);
    this.#nodes = [drawn, ...drawn.querySelectorAll("*")];
    this.#size();
    this.drawn();
    return true;
  }

  nodeOf(part: Part): SVGGraphicsElement | undefined {
    return this.#nodes[part.n] as SVGGraphicsElement | undefined;
  }

  /** How `part` is painted by all there is, in a file with a style sheet of its own; undefined in
   * another, where its attributes tell. */
  painted(part: Part, name: string): string | undefined {
    const styles = this.#stylesOf(part);
    return (styles && plain(styles.getPropertyValue(name))) || undefined;
  }

  /** Whether a rule of the file's style sheet wins over the attribute `name` of `part`. */
  overrules(part: Part, name: string, value: string): boolean {
    const node = this.nodeOf(part);
    const styles = this.#stylesOf(part);
    if (!node || !styles) return false;
    const was = (["style", name] as const).map((n) => [n, node.getAttribute(n)] as const);
    // the value it goes to, not one on the way there
    node.style.setProperty("transition", "none", "important");
    node.style.removeProperty(name);
    node.setAttribute(name, value);
    const byAttribute = styles.getPropertyValue(name);
    node.style.setProperty(name, inStyle(name, value));
    const wins = styles.getPropertyValue(name) !== byAttribute;
    for (const [n, v] of was) v === null ? node.removeAttribute(n) : node.setAttribute(n, v);
    return wins;
  }

  #stylesOf(part: Part): CSSStyleDeclaration | undefined {
    const node = this.nodeOf(part);
    if (!node || !this.#parts.some((p) => p.name === "style")) return undefined;
    return node.ownerDocument.defaultView?.getComputedStyle(node);
  }

  /** A point of the screen, as one of the sheet. */
  at({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const { left, top } = this.sheet.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  }

  /** A point of the sheet, in the coordinates of what `group` holds. */
  into(group: Part, point: Point): Point | undefined {
    const node = this.nodeOf(group);
    const back = node && undone(matrixOf(node) ?? [0, 0, 0, 0, 0, 0]);
    return back && through(back, point);
  }

  /** The box of a part, in the coordinates of what it is in; undefined while it isn't drawn. */
  boxOf(part: Part): Box | undefined {
    const node = this.nodeOf(part);
    const own = readTransform(attribute(part, "transform"));
    if (!node?.getBBox || !own || !node.getClientRects().length) return undefined;
    try {
      const { x, y, width, height } = node.getBBox();
      return around(cornersOf({ x, y, width, height }).map((p) => through(own, p)));
    } catch {
      return undefined;
    }
  }

  /** The corners of a box in the coordinates of `group`, on the sheet. */
  corners(group: Part, box: Box): Point[] | undefined {
    const node = this.nodeOf(group);
    const m = node && matrixOf(node);
    return m && cornersOf(box).map((p) => through(m, p));
  }

  /** What is at a point of the sheet: the outermost group there that is no layer, or, within
   * `inside`, the next one in. */
  pick(point: Point, inside?: Part): Part | undefined {
    const frame = this.#frame.contentDocument;
    if (!frame) return undefined;
    for (const dx of NEAR)
      for (const dy of NEAR)
        for (const node of frame.elementsFromPoint?.(point.x + dx, point.y + dy) ?? []) {
          const part = this.#parts[this.#nodes.indexOf(node)];
          if (!part?.parent || isLocked(part)) continue;
          const way: Part[] = [];
          for (let p: Part | undefined = part; p?.parent; p = p.parent) way.unshift(p);
          const first = way.findIndex((p) => !isLayer(p));
          const within = inside ? way.indexOf(inside) + 1 : 0;
          const found = way[Math.max(first, within)] ?? way.at(-1);
          // what is drawn of a text is in its lines
          const text = way.find((p) => p.name === "text");
          return text && found && way.indexOf(found) > way.indexOf(text) ? text : found;
        }
    return undefined;
  }
}
