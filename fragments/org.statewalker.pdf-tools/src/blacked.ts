// The pages of a PDF without what is to go from them, by PDFium: words and areas are found on each,
// what stands there is taken out of the page's drawing, and a black box is drawn in its place. Notes
// and fields become a part of their page first, so that nothing is kept beside what is seen.

import type { Words } from "./found.js";
import { type Area, type Match, Refused } from "./job.js";
import { type Limits, PIXELS } from "./limits.js";
import { opened } from "./pdfium.js";
import { latin } from "./source.js";

/** A place on a page, in its own units. */
interface Box {
  left: number;
  bottom: number;
  right: number;
  top: number;
}
/** A page drawn: red, green, blue and one unused byte a pixel. */
export interface Drawn {
  width: number;
  height: number;
  data: Uint8Array;
}

/** PDFium's own numbers. */
const KIND = { path: 2, picture: 3, shading: 4, form: 5 };
const NOTE = { text: 1, link: 2, popup: 16 };
/** A note that is not shown: hidden, or not on a screen. */
const UNSEEN = 2 | 32;
/** Notes too, and red first. */
const DRAW = 0x01 | 0x10;
const WHITE = 0xffffffff;
const BLACK = 0xff000000;
/** What a drawing may have within an area and still say nothing: a line, a box, a cell. */
const PLAIN = 6;
const CURVE = 1;
/** A shape with more points is not looked at: it may be a handwriting. */
const SEGMENTS = 2000;
/** The bytes PDFium keeps for a point of a shape: its place, its kind. */
const POINT = 12;
/** Half of a line's width, at most. */
const LINE = 1;
/** Forms in forms. */
const DEEP = 20;
/** Dots an inch at which a page is compared with what it was. */
const COMPARED = 60;
/** As few dots as will do when nobody looks. */
const LOOKED = 4;
/** The letters shown around a word found. */
const AROUND = 40;
const LISTED = 2000;

type Open = Awaited<ReturnType<typeof opened>>;

/** What the pages of a PDF hold of the words and in the areas; `without` takes it out. */
export class Pages {
  readonly #open: Open;
  readonly #form: number;
  readonly count: number;
  /** Numbers that PDFium writes: read at once. */
  readonly #cells: number;

  private constructor(open: Open) {
    this.#open = open;
    this.count = open.pages;
    const { its, document } = open;
    this.#form = its.PDFiumExt_InitFormFillEnvironment(document, its.PDFiumExt_OpenFormFillInfo());
    this.#cells = open.room(64);
  }
  static async open(bytes: Uint8Array, module: WebAssembly.Module, limits: Limits) {
    const open = await opened(bytes, module);
    if (open.its.EPDF_IsEncrypted(open.document)) throw new Refused("protected");
    if (open.pages > limits.pages) throw new Refused("too-large");
    return new Pages(open);
  }

  /** Does `work` with a page, from 0. */
  on<T>(at: number, work: (page: Page) => T): T {
    const { its, document } = this.#open;
    const page = its.FPDF_LoadPage(document, at);
    if (!page) throw new Refused("damaged");
    try {
      return work(new Page(this.#open, page, this.#form, this.#cells));
    } finally {
      its.FPDF_ClosePage(page);
    }
  }

  bytes(limits: Limits): Uint8Array {
    const { its, document, room, bytesAt } = this.#open;
    const writer = its.PDFiumExt_OpenFileWriter();
    its.PDFiumExt_SaveAsCopy(document, writer);
    const size = its.PDFiumExt_GetFileWriterSize(writer);
    if (!size) throw new Refused("damaged");
    if (size > limits.made) throw new Refused("too-large");
    const at = room(size);
    its.PDFiumExt_GetFileWriterData(writer, at, size);
    return bytesAt(at, size);
  }
}

export class Page {
  readonly #open: Open;
  readonly #page: number;
  readonly #form: number;
  readonly #cells: number;
  /** As it is shown, in points. */
  readonly width: number;
  readonly height: number;

  constructor(open: Open, page: number, form: number, cells: number) {
    this.#open = open;
    this.#page = page;
    this.#form = form;
    this.#cells = cells;
    this.width = open.its.FPDF_GetPageWidthF(page);
    this.height = open.its.FPDF_GetPageHeightF(page);
  }

  #numbers(bytes: 4 | 8, count: number): number[] {
    const { buffer } = this.#open.bytesAt(this.#cells, bytes * count);
    return [...(bytes === 4 ? new Float32Array(buffer) : new Float64Array(buffer))];
  }

  #notes(each: (note: number, kind: number) => "gone" | undefined) {
    const { its } = this.#open;
    for (let i = its.FPDFPage_GetAnnotCount(this.#page) - 1; i >= 0; i--) {
      const note = its.FPDFPage_GetAnnot(this.#page, i);
      const gone = note ? each(note, its.FPDFAnnot_GetSubtype(note)) : "gone";
      if (note) its.FPDFPage_CloseAnnot(note);
      if (gone) its.FPDFPage_RemoveAnnot(this.#page, i);
    }
  }

  /** Takes away the notes whose words are not seen on the page: behind a sign, or hidden. Answers
   * whether it has others than links. */
  clear(): boolean {
    let any = false;
    this.#notes((note, kind) => {
      if (kind !== NOTE.link) any = true;
      const unseen =
        kind === NOTE.text ||
        kind === NOTE.popup ||
        this.#open.its.FPDFAnnot_GetFlags(note) & UNSEEN;
      return unseen && kind !== NOTE.link ? "gone" : undefined;
    });
    return any;
  }

  /** Makes its notes and fields a part of it. Links stay. */
  flatten() {
    // one that no program gave a look gets its look when the page is drawn
    let any = false;
    this.#notes((_, kind) => {
      any ||= kind !== NOTE.link;
      return undefined;
    });
    if (any) this.drawn(LOOKED);
    this.#notes((note, kind) =>
      // one that draws nothing is taken away
      kind === NOTE.link || this.#open.its.EPDFAnnot_Flatten(this.#page, note) ? undefined : "gone",
    );
  }

  /** Takes away the links that lie in one of the boxes, or all. */
  unlink(boxes?: readonly Box[]) {
    this.#notes((note, kind) => {
      if (kind !== NOTE.link) return undefined;
      if (!boxes) return "gone";
      const c = this.#cells;
      if (!this.#open.its.FPDFAnnot_GetRect(note, c)) return "gone";
      const [left = 0, top = 0, right = 0, bottom = 0] = this.#numbers(4, 4);
      const its = { left, top, right, bottom };
      return boxes.some((box) => overlap(box, its)) ? "gone" : undefined;
    });
  }

  /** Has the page letters in one of the boxes? */
  saysIn(boxes: readonly Box[]): boolean {
    const { its, bytesAt } = this.#open;
    return this.#reading((text, count) => {
      for (let i = 0; i < count; i++) {
        const c = this.#cells;
        if (its.FPDFText_IsGenerated(text, i) === 1 || its.FPDFText_GetUnicode(text, i) <= 32)
          continue;
        const unseen = this.#unseen(text, i);
        if (!unseen && !its.FPDFText_GetCharBox(text, i, c, c + 8, c + 16, c + 24)) continue;
        const [l = 0, r = 0, b = 0, t = 0] = unseen
          ? [unseen.left, unseen.right, unseen.bottom, unseen.top]
          : new Float64Array(bytesAt(c, 32).buffer);
        const [x, y] = [(l + r) / 2, (b + t) / 2];
        if (boxes.some((box) => x > box.left && x < box.right && y > box.bottom && y < box.top))
          return true;
      }
      return false;
    });
  }

  /** Its text, letter by letter. */
  letters(): string[] {
    return this.#reading((text, count) =>
      Array.from({ length: count }, (_, i) => {
        const code = this.#open.its.FPDFText_GetUnicode(text, i);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\0";
      }),
    );
  }
  #reading<T>(read: (text: number, count: number) => T): T {
    const { its } = this.#open;
    const text = its.FPDFText_LoadPage(this.#page);
    if (!text) throw new Refused("damaged");
    try {
      return read(text, its.FPDFText_CountChars(text));
    } finally {
      its.FPDFText_ClosePage(text);
    }
  }

  /** The boxes around some of its letters, one for each line. */
  around(from: number, to: number): Box[] {
    const { its } = this.#open;
    return this.#reading((text) => {
      const c = this.#cells;
      const boxes: Box[] = [];
      for (let i = 0, n = its.FPDFText_CountRects(text, from, to - from); i < n; i++) {
        its.FPDFText_GetRect(text, i, c, c + 8, c + 16, c + 24);
        const [left = 0, top = 0, right = 0, bottom = 0] = this.#numbers(8, 4);
        if (right > left && top > bottom) boxes.push({ left, top, right, bottom });
      }
      for (let i = from; i < to; i++) {
        const its = this.#unseen(text, i);
        const last = boxes.at(-1);
        if (its && last && sameLine(last, its))
          Object.assign(last, {
            left: Math.min(last.left, its.left),
            right: Math.max(last.right, its.right),
          });
        else if (its) boxes.push(its);
      }
      return boxes;
    });
  }

  /** The place of a letter that is there and not drawn, as of the text that was recognized in a scan:
   * its font may have no shapes, or others than the picture under it. So it is all the room that a
   * letter of its size takes, and a little more. Undefined for one that is drawn. */
  #unseen(text: number, i: number): Box | undefined {
    const { its, bytesAt } = this.#open;
    const object = its.FPDFText_GetTextObject(text, i);
    if (!object || its.FPDFTextObj_GetTextRenderMode(object) !== NO_MARK) return undefined;
    if (!its.FPDFText_GetLooseCharBox(text, i, this.#cells)) return undefined;
    const room = new Float32Array(bytesAt(this.#cells, 16).slice().buffer);
    const [left = 0, top = 0, right = 0, bottom = 0] = room;
    const more = Math.min(Math.abs(right - left), Math.abs(top - bottom)) * 0.15;
    return {
      left: Math.min(left, right) - more,
      right: Math.max(left, right) + more,
      bottom: Math.min(top, bottom) - more,
      top: Math.max(top, bottom) + more,
    };
  }

  /** An area as the page is shown, in the page's own units; undefined when it is not on it. */
  place({ left, top, width, height }: Area): Box | undefined {
    const { its } = this.#open;
    const [l, t] = [Math.max(0, left), Math.max(0, top)];
    const [r, b] = [Math.min(this.width, left + width), Math.min(this.height, top + height)];
    if (r - l <= 0 || b - t <= 0) return undefined;
    const FINE = 100;
    const corner = (x: number, y: number) => {
      const c = this.#cells;
      const [w, h] = [Math.round(this.width * FINE), Math.round(this.height * FINE)];
      const at = [Math.round(x * FINE), Math.round(y * FINE)] as const;
      its.FPDF_DeviceToPage(this.#page, 0, 0, w, h, 0, ...at, c, c + 8);
      return this.#numbers(8, 2) as [number, number];
    };
    const [[x1, y1], [x2, y2]] = [corner(l, t), corner(r, b)];
    return {
      left: Math.min(x1, x2),
      right: Math.max(x1, x2),
      bottom: Math.min(y1, y2),
      top: Math.max(y1, y2),
    };
  }

  /** Takes out what stands in the boxes, which are black then. False when something is left under
   * one that PDFium can't cut: the page has to become a picture. */
  blacken(boxes: readonly Box[]): boolean {
    const { its, room } = this.#open;
    let sure = this.#cutDrawings(boxes);
    const at = room(16);
    for (const { left, top, right, bottom } of boxes) {
      const its4 = new Uint8Array(Float32Array.of(left, top, right, bottom).buffer);
      this.#open.put(at, its4);
      if (!its.EPDFText_RedactInRect(this.#page, at, true, true)) sure = false;
    }
    return sure;
  }

  /** Lines and shapes are not cut by PDFium: those within a box go; one that is only partly in it
   * is no harm when it is plain, as a table's lines are. */
  #cutDrawings(boxes: readonly Box[]): boolean {
    const { its } = this.#open;
    let sure = true;
    const clips = new Map<string, boolean>();
    const look = (object: number, to: Matrix, depth: number): "within" | undefined => {
      const kind = its.FPDFPageObj_GetType(object);
      // what cuts a thing out stays when the thing is cut: it may be a handwriting itself
      const clip = its.FPDFPageObj_GetClipPath(object);
      for (let i = 0, n = clip ? its.FPDFClipPath_CountPaths(clip) : 0; i < n; i++) {
        const count = its.FPDFClipPath_CountPathSegments(clip, i);
        const of = (j: number) => its.FPDFClipPath_GetPathSegment(clip, i, j);
        // thousands of things may be cut out by one shape: its points are compared as they lie there
        const first = count > 0 ? of(0) : 0;
        const size = count * POINT;
        const key =
          first && of(count - 1) - first === size - POINT && count <= SEGMENTS
            ? [to.join(), latin(this.#open.bytesAt(first, size))].join(" ")
            : undefined;
        const passes = (key !== undefined && clips.get(key)) || this.#passes(count, of, to, boxes);
        if (key !== undefined) clips.set(key, passes);
        if (!passes) sure = false;
      }
      if (kind === KIND.form) {
        if (depth > DEEP) {
          sure = false;
          return undefined;
        }
        its.FPDFPageObj_GetMatrix(object, this.#cells);
        const inner = times(this.#numbers(4, 6) as unknown as Matrix, to);
        for (let i = 0, n = its.FPDFFormObj_CountObjects(object); i < n; i++)
          // what several drawings may share is not taken from one
          if (look(its.FPDFFormObj_GetObject(object, i), inner, depth + 1)) sure = false;
        return undefined;
      }
      if (kind !== KIND.path && kind !== KIND.shading) return undefined;
      const c = this.#cells;
      if (!its.FPDFPageObj_GetBounds(object, c, c + 4, c + 8, c + 12)) return undefined;
      const [l = 0, b = 0, r = 0, t = 0] = this.#numbers(4, 4);
      const box = moved({ left: l, bottom: b, right: r, top: t }, to);
      const hit = boxes.filter((its) => overlap(its, box));
      if (!hit.length) return undefined;
      if (hit.some((its) => holds(its, box))) return "within";
      if (kind === KIND.path) {
        its.FPDFPageObj_GetMatrix(object, c);
        const own = times(this.#numbers(4, 6) as unknown as Matrix, to);
        const of = (i: number) => its.FPDFPath_GetPathSegment(object, i);
        if (this.#passes(its.FPDFPath_CountSegments(object), of, own, hit)) return undefined;
      }
      sure = false;
      return undefined;
    };
    for (let i = its.FPDFPage_CountObjects(this.#page) - 1; i >= 0; i--) {
      const object = its.FPDFPage_GetObject(this.#page, i);
      if (look(object, [1, 0, 0, 1, 0, 0], 0) !== "within") continue;
      if (its.FPDFPage_RemoveObject(this.#page, object)) its.FPDFPageObj_Destroy(object);
      else sure = false;
    }
    return sure;
  }
  /** Does a shape only pass the boxes: they lie within it, or are crossed by a plain one's lines? */
  #passes(
    count: number,
    segmentAt: (i: number) => number,
    to: Matrix,
    boxes: readonly Box[],
  ): boolean {
    const { its } = this.#open;
    if (count <= 0) return true;
    if (count > SEGMENTS) return false;
    const c = this.#cells;
    let curved = false;
    const points = Array.from({ length: count }, (_, i) => {
      const segment = segmentAt(i);
      curved ||= its.FPDFPathSegment_GetType(segment) === CURVE;
      its.FPDFPathSegment_GetPoint(segment, c, c + 4);
      const [x = 0, y = 0] = this.#numbers(4, 2);
      return moved({ left: x, right: x, bottom: y, top: y }, to);
    });
    if (count <= PLAIN && !curved) return true;
    // a curve lies within its four points, a line within its two: none of these is over a box
    return points.every((_, i) => {
      const some = points.slice(Math.max(0, i - 3), i + 1);
      const around = {
        left: Math.min(...some.map((p) => p.left)) - LINE,
        right: Math.max(...some.map((p) => p.right)) + LINE,
        bottom: Math.min(...some.map((p) => p.bottom)) - LINE,
        top: Math.max(...some.map((p) => p.top)) + LINE,
      };
      return !boxes.some((box) => overlap(box, around));
    });
  }

  /** Has the page drawn anew say what was done to it. */
  write() {
    if (!this.#open.its.FPDFPage_GenerateContent(this.#page)) throw new Refused("damaged");
  }

  /** The page as it is seen, `boxes` of it black. */
  drawn(dots: number, boxes: readonly Box[] = []): Drawn {
    const { its, bytesAt } = this.#open;
    const most = Math.sqrt(PIXELS / Math.max(1, this.width * this.height));
    const scale = Math.min(dots / 72, most);
    const width = Math.max(1, Math.round(this.width * scale));
    const height = Math.max(1, Math.round(this.height * scale));
    const bitmap = its.FPDFBitmap_Create(width, height, 0);
    if (!bitmap) throw new Refused("too-large");
    its.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE);
    its.FPDF_RenderPageBitmap(bitmap, this.#page, 0, 0, width, height, 0, DRAW);
    if (this.#form) its.FPDF_FFLDraw(this.#form, bitmap, this.#page, 0, 0, width, height, 0, DRAW);
    for (const box of this.pixels(boxes, width, height))
      its.FPDFBitmap_FillRect(
        bitmap,
        box.left,
        box.top,
        box.right - box.left,
        box.bottom - box.top,
        BLACK,
      );
    const data = bytesAt(its.FPDFBitmap_GetBuffer(bitmap), width * height * 4);
    its.FPDFBitmap_Destroy(bitmap);
    return { width, height, data };
  }
  /** The pixels that boxes touch, the top being 0. */
  pixels(boxes: readonly Box[], width: number, height: number): Box[] {
    const { its, bytesAt } = this.#open;
    const c = this.#cells;
    const corner = (x: number, y: number) => {
      // a finer picture than the one drawn, as PDFium gives whole numbers
      const FINE = 16;
      its.FPDF_PageToDevice(this.#page, 0, 0, width * FINE, height * FINE, 0, x, y, c, c + 4);
      const [a = 0, b = 0] = new Int32Array(bytesAt(c, 8).buffer);
      return [a / FINE, b / FINE] as const;
    };
    return boxes.map(({ left, top, right, bottom }) => {
      const [[x1, y1], [x2, y2]] = [corner(left, top), corner(right, bottom)];
      const within = (v: number, most: number) => Math.min(most, Math.max(0, v));
      return {
        left: within(Math.floor(Math.min(x1, x2)), width),
        right: within(Math.ceil(Math.max(x1, x2)), width),
        top: within(Math.floor(Math.min(y1, y2)), height),
        bottom: within(Math.ceil(Math.max(y1, y2)), height),
      };
    });
  }

  /** Are there words that a person sees, and that no text says: letters of a font that doesn't say
   * what they are, or a picture as large as a scan, whatever text is printed on it? */
  hidesWords(): boolean {
    const { its } = this.#open;
    const nameless = this.#reading((text, count) => {
      // a sign alone, such as the dot of a list, is no word
      for (let i = 0, run = 0; i < count; i++) {
        const none = its.FPDFText_HasUnicodeMapError(text, i) === 1;
        run = none ? run + 1 : 0;
        if (run > 1) return true;
      }
      return false;
    });
    return nameless || this.#pictured() >= SCAN * this.width * this.height;
  }
  /** How much of the page is pictures, in its own points. */
  #pictured(): number {
    const { its } = this.#open;
    let sum = 0;
    const look = (object: number, to: Matrix, depth: number) => {
      const kind = its.FPDFPageObj_GetType(object);
      if (kind !== KIND.form && kind !== KIND.picture) return;
      its.FPDFPageObj_GetMatrix(object, this.#cells);
      const inner = times(this.#numbers(4, 6) as unknown as Matrix, to);
      if (kind === KIND.picture) {
        // a picture is drawn in a square of one point
        const [a, b, c, d] = inner;
        sum += Math.abs(a * d - b * c);
      } else if (depth <= DEEP)
        for (let i = 0, n = its.FPDFFormObj_CountObjects(object); i < n; i++)
          look(its.FPDFFormObj_GetObject(object, i), inner, depth + 1);
    };
    for (let i = 0, n = its.FPDFPage_CountObjects(this.#page); i < n; i++)
      look(its.FPDFPage_GetObject(this.#page, i), [1, 0, 0, 1, 0, 0], 0);
    return sum;
  }

  /** Is there something drawn that has no text? */
  hasPicture(): boolean {
    const { its } = this.#open;
    for (let i = 0, n = its.FPDFPage_CountObjects(this.#page); i < n; i++) {
      const kind = its.FPDFPageObj_GetType(its.FPDFPage_GetObject(this.#page, i));
      if (kind === KIND.picture || kind === KIND.form) return true;
    }
    return false;
  }
}

/** The way of drawing a text that leaves no mark. */
const NO_MARK = 3;
const sameLine = (a: Box, b: Box) =>
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.bottom - b.bottom) < 0.5 &&
  a.left <= b.right &&
  b.left <= a.right;

/** The part of a page that pictures with words in them take. */
const SCAN = 0.1;

type Matrix = readonly [number, number, number, number, number, number];
const times = ([a, b, c, d, e, f]: Matrix, [A, B, C, D, E, F]: Matrix): Matrix => [
  a * A + b * C,
  a * B + b * D,
  c * A + d * C,
  c * B + d * D,
  e * A + f * C + E,
  e * B + f * D + F,
];
function moved({ left, bottom, right, top }: Box, [a, b, c, d, e, f]: Matrix): Box {
  const corners = [left, right].flatMap((x) =>
    [bottom, top].map((y) => [a * x + c * y + e, b * x + d * y + f] as const),
  );
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  };
}
const overlap = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;
const holds = (out: Box, its: Box) =>
  out.left <= its.left && out.right >= its.right && out.bottom <= its.bottom && out.top >= its.top;

/** Is a page of the new file what it was, but for what was blacked out? */
export function same(was: Page, now: Page, { boxes }: Blackened, at: number): boolean {
  was.clear();
  // a link that is gone may have had a border
  for (const page of [was, now]) page.unlink();
  const before = was.drawn(COMPARED);
  const after = now.drawn(COMPARED);
  return alike(before, after, was.pixels(boxes.get(at) ?? [], before.width, before.height));
}
function alike(was: Drawn, is: Drawn, boxes: readonly Box[]): boolean {
  const { width, height } = was;
  let other = 0;
  if (is.width !== width || is.height !== height) return false;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let far = 0;
      for (let c = 0; c < 3; c++)
        far = Math.max(far, Math.abs((was.data[i + c] as number) - (is.data[i + c] as number)));
      if (far < 80) continue;
      // letters at the edge of a box may be drawn a little aside
      if (
        boxes.some((b) => x >= b.left - 2 && x < b.right + 2 && y >= b.top - 2 && y < b.bottom + 2)
      )
        continue;
      other++;
    }
  return other <= OTHER * width * height;
}
/** So small a part of a page may look otherwise: a few edges. */
const OTHER = 0.0005;

export interface Blackened {
  matches: Match[];
  /** How many there are: the list has an end. */
  found: number;
  /** Which of the words are on the pages. */
  seen: Set<number>;
  /** Pages with words that are not seen: scans, large pictures, letters without a meaning. */
  unread: number[];
  /** Pages (from 0) that can't be kept without what was to go: each becomes a picture. */
  pictures: Set<number>;
  /** The places of each page that are black (from 0). */
  boxes: Map<number, Box[]>;
  /** How many of the words are left on each page: those not chosen. */
  left: number[];
}

/** Finds, and takes out when `chosen` says so. */
export function blacken(
  pages: Pages,
  words: Words,
  areas: readonly Area[],
  chosen: ReadonlySet<number> | "all" | "none",
): Blackened {
  const made: Blackened = {
    matches: [],
    found: 0,
    seen: new Set(),
    unread: [],
    pictures: new Set(),
    boxes: new Map(),
    left: [],
  };
  for (let at = 0; at < pages.count; at++)
    pages.on(at, (page) => {
      const flat = page.clear();
      page.flatten();
      const letters = page.letters();
      const bare = !letters.some((l) => /\S/.test(l));
      if ((bare && page.hasPicture()) || page.hidesWords()) made.unread.push(at + 1);
      const boxes: Box[] = [];
      let left = 0;
      for (const { from, to, word } of words.in(letters)) {
        const number = ++made.found;
        made.seen.add(word);
        if (made.matches.length < LISTED)
          made.matches.push({
            number,
            page: at + 1,
            word,
            text: said(letters, from, to),
          });
        if (chosen === "all" || (chosen !== "none" && chosen.has(number)))
          boxes.push(...page.around(from, to));
        else left++;
      }
      made.left.push(left);
      if (chosen === "none") return;
      for (const area of areas) {
        const box = area.page === at + 1 && page.place(area);
        if (box) boxes.push(box);
      }
      if (!boxes.length && !flat) return;
      made.boxes.set(at, boxes);
      page.unlink(boxes);
      if (boxes.length && !page.blacken(boxes)) made.pictures.add(at);
      page.write();
    });
  return made;
}

/** A word found, and some of the line before it and after. */
const said = (letters: readonly string[], from: number, to: number) =>
  letters
    .slice(Math.max(0, from - AROUND), to + AROUND)
    .join("")
    .replace(/[\s\p{Cc}\ufffe]+/gu, " ")
    .trim();
