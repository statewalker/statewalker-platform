// A PDF as it is read to take pages from: its pages, where its links lead, its bookmarks. Nothing of
// it is trusted: each walk remembers where it was, and has an end.

import {
  decodePDFRawStream,
  EncryptedPDFError,
  PDFArray,
  type PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";
import { name } from "./copy.js";
import { Refused } from "./job.js";
import { type Limits, UNPACKED } from "./limits.js";
import { unfiltered } from "./pixels.js";

/** The most entries of a tree of names or bookmarks looked at, and how deep. */
const ENTRIES = 50_000;
const DEEP = 200;

interface Page {
  ref?: PDFRef;
  dict: PDFDict;
  /** What the nodes over it say for it. */
  inherited: Map<PDFName, PDFObject>;
}
export interface Bookmark {
  title: PDFObject;
  to?: PDFObject;
  kids: Bookmark[];
}

let bounded = false;
let unpacked = 0;
/** It was too much: the library may take the error for a damaged stream's and go on. */
let burst = false;
/** Has the library stop a stream that unpacks to too much: it has no limit of its own. */
function bound(context: PDFContext) {
  unpacked = 0;
  burst = false;
  if (bounded) return;
  const dict = context.obj({ Filter: "FlateDecode" });
  // an empty stream, as zlib writes it
  let its = decodePDFRawStream(PDFRawStream.of(dict, Uint8Array.of(120, 156, 3, 0, 0, 0, 0, 1)));
  while (its && !Object.hasOwn(its, "ensureBuffer")) its = Object.getPrototypeOf(its);
  const proto = its as unknown as { ensureBuffer(size: number): Uint8Array } | null;
  if (!proto) throw new Error("This version of pdf-lib unpacks streams in another way");
  const ensure = proto.ensureBuffer;
  proto.ensureBuffer = function (this: { buffer: Uint8Array }, size: number) {
    const before = this.buffer.length;
    burst ||= size > UNPACKED.one || unpacked > UNPACKED.all;
    if (burst) throw new Refused("too-large");
    const buffer = ensure.call(this, size);
    unpacked += buffer.length - before;
    return buffer;
  };
  bounded = true;
}

export class Source {
  readonly context: PDFContext;
  readonly pages: Page[] = [];
  readonly #document: PDFDocument;
  #named?: Map<string, PDFObject>;
  #bookmarks?: Bookmark[];

  private constructor(document: PDFDocument, limits: Limits) {
    this.#document = document;
    this.context = document.context;
    this.#walk(limits.pages);
    if (!this.pages.length) throw new Refused("damaged");
  }

  static async open(bytes: Uint8Array, limits: Limits): Promise<Source> {
    try {
      bound((await PDFDocument.create({ updateMetadata: false })).context);
      const document = await PDFDocument.load(bytes, {
        updateMetadata: false,
        warnOnInvalidObjects: false,
        parseSpeed: Number.POSITIVE_INFINITY,
      });
      if (burst) throw new Refused("too-large");
      return new Source(document, limits);
    } catch (e) {
      if (burst) throw new Refused("too-large");
      if (e instanceof Refused) throw e;
      throw new Refused(e instanceof EncryptedPDFError ? "protected" : "damaged");
    }
  }

  get document(): PDFDocument {
    return this.#document;
  }
  get catalog(): PDFDict {
    return this.#document.catalog;
  }

  dict(object: PDFObject | undefined): PDFDict | undefined {
    const its = this.context.lookup(object);
    return its instanceof PDFDict ? its : undefined;
  }
  list(object: PDFObject | undefined): PDFObject[] {
    const its = this.context.lookup(object);
    return its instanceof PDFArray ? its.asArray() : [];
  }

  #walk(most: number) {
    const seen = new Set<PDFDict>();
    const walk = (object: PDFObject | undefined, over: Page["inherited"], depth: number) => {
      const dict = this.dict(object);
      // a page that is not there (the file was cut off) is not passed over in silence
      if (!dict) throw new Refused("damaged");
      if (depth > DEEP) return;
      const inherited = new Map(over);
      for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"].map(name)) {
        const value = dict.get(key);
        if (value) inherited.set(key, value);
      }
      if (!dict.has(name("Kids"))) {
        if (this.pages.length >= most) throw new Refused("too-large");
        const drawn = dict.get(name("Contents"));
        if (drawn && !this.context.lookup(drawn)) throw new Refused("damaged");
        this.pages.push({
          dict,
          inherited,
          ...(object instanceof PDFRef ? { ref: object } : {}),
        });
        return;
      }
      if (seen.has(dict)) return;
      seen.add(dict);
      for (const kid of this.list(dict.get(name("Kids")))) walk(kid, inherited, depth + 1);
    };
    walk(this.catalog.get(name("Pages")), new Map(), 0);
  }

  /** The annotations of a page that are objects of their own: links, notes, a form's fields. */
  annotations(at: number): PDFRef[] {
    return this.list(this.pages[at]?.dict.get(name("Annots"))).filter((a) => a instanceof PDFRef);
  }

  /** How a page is turned already. */
  turnOf(at: number): number {
    const turn = this.context.lookup(this.pages[at]?.inherited.get(name("Rotate")));
    const by = turn instanceof PDFNumber ? turn.asNumber() : 0;
    return by % 90 === 0 ? by : 0;
  }

  /** The page a destination names, and how it is shown there. */
  placeOf(to: PDFObject): { page: PDFRef; rest: PDFObject[] } | undefined {
    let its = this.context.lookup(to);
    const named = textOf(its);
    if (named !== undefined) its = this.context.lookup(this.#names().get(named));
    if (its instanceof PDFDict) its = this.context.lookup(its.get(name("D")));
    if (!(its instanceof PDFArray)) return undefined;
    const [first, ...rest] = its.asArray();
    // some name a page by its number
    const page = first instanceof PDFNumber ? this.pages[first.asNumber()]?.ref : first;
    return page instanceof PDFRef ? { page, rest } : undefined;
  }

  #names(): Map<string, PDFObject> {
    if (this.#named) return this.#named;
    const named = new Map<string, PDFObject>();
    this.#named = named;
    for (const [key, value] of this.dict(this.catalog.get(name("Dests")))?.entries() ?? [])
      named.set(key.decodeText(), value);
    const seen = new Set<PDFDict>();
    const walk = (object: PDFObject | undefined, depth: number) => {
      const node = this.dict(object);
      if (!node || seen.has(node) || depth > DEEP || named.size > ENTRIES) return;
      seen.add(node);
      const entries = this.list(node.get(name("Names")));
      for (let i = 0; i + 1 < entries.length; i += 2) {
        const key = textOf(this.context.lookup(entries[i]));
        if (key !== undefined) named.set(key, entries[i + 1] as PDFObject);
      }
      for (const kid of this.list(node.get(name("Kids")))) walk(kid, depth + 1);
    };
    walk(this.dict(this.catalog.get(name("Names")))?.get(name("Dests")), 0);
    return named;
  }

  bookmarks(): Bookmark[] {
    if (this.#bookmarks) return this.#bookmarks;
    const seen = new Set<PDFDict>();
    const row = (first: PDFObject | undefined, depth: number): Bookmark[] => {
      const found: Bookmark[] = [];
      for (let at = this.dict(first); at; at = this.dict(at.get(name("Next")))) {
        if (seen.has(at) || seen.size > ENTRIES || depth > DEEP) break;
        seen.add(at);
        const title = this.context.lookup(at.get(name("Title")));
        const action = this.dict(at.get(name("A")));
        const to =
          at.get(name("Dest")) ??
          (this.context.lookup(action?.get(name("S"))) === name("GoTo")
            ? action?.get(name("D"))
            : undefined);
        const kids = row(at.get(name("First")), depth + 1);
        if (textOf(title) !== undefined && title)
          found.push({ title, kids, ...(to ? { to } : {}) });
      }
      return found;
    };
    this.#bookmarks = row(this.dict(this.catalog.get(name("Outlines")))?.get(name("First")), 0);
    return this.#bookmarks;
  }

  /** What a drawing says; undefined when it can't be read. */
  unpacked(stream: PDFRawStream): string | undefined {
    if (!stream.contents.length) return "";
    const how = this.context.lookup(stream.dict.get(name("DecodeParms")));
    for (const each of how instanceof PDFArray ? how.asArray() : [how]) {
      const by = this.context.lookup(this.dict(each)?.get(name("Predictor")));
      if (by instanceof PDFNumber && by.asNumber() > 1) return undefined;
    }
    // it is looked at and let go: it does not count with what stays in memory
    const before = unpacked;
    try {
      return latin(decodePDFRawStream(stream).decode());
    } catch {
      if (burst) throw new Refused("too-large");
      return undefined;
    } finally {
      unpacked = before;
    }
  }

  /** How a stream is packed, the outermost first. */
  filtersOf(dict: PDFDict): string[] {
    const its = this.context.lookup(dict.get(name("Filter")));
    return (its instanceof PDFArray ? its.asArray() : [its]).flatMap(
      (f) => textOf(this.context.lookup(f)) ?? [],
    );
  }

  /** What a stream of rows holds, each of so many bytes, `pixel` of them for one; undefined when it
   * can't be read, or is too much. */
  bytesOf(stream: PDFRawStream, row: number, pixel: number): Uint8Array | undefined {
    if (!this.filtersOf(stream.dict).length) return stream.contents;
    const how = this.dict(this.list(stream.dict.get(name("DecodeParms")))[0]);
    const said = (key: string, or: number) => {
      const its = this.context.lookup(
        (how ?? this.dict(stream.dict.get(name("DecodeParms"))))?.get(name(key)),
      );
      return its instanceof PDFNumber ? its.asNumber() : or;
    };
    const filtered = said("Predictor", 1);
    if (filtered > 1)
      if (filtered < 10 || said("Columns", 1) * pixel !== row || said("Colors", 1) !== pixel)
        return undefined;
    const before = unpacked;
    try {
      const bytes = decodePDFRawStream(stream).decode();
      return filtered > 1 ? unfiltered(bytes, row, pixel) : bytes;
    } catch {
      burst = false;
      return undefined;
    } finally {
      unpacked = before;
    }
  }

  /** What the document says of itself: its title, its author. */
  get info(): PDFDict | undefined {
    return this.dict(this.context.trailerInfo.Info);
  }
}

/** A letter for each byte, as pdf-lib reads names (`TextDecoder` has no such encoding: what it calls
 * latin1 is another). */
export function latin(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
}

/** A name or a text, as one key; undefined for anything else. */
export const textOf = (object: PDFObject | undefined): string | undefined =>
  object instanceof PDFName || object instanceof PDFString || object instanceof PDFHexString
    ? object.decodeText()
    : undefined;
