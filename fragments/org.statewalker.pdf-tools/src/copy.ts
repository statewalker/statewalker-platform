// Chosen pages of a PDF, copied into another with all they need and nothing else. The pages left out
// are not in the result, not even unseen: whatever leads to one leads nowhere there.

import {
  PDFArray,
  type PDFContext,
  PDFDict,
  PDFInvalidObject,
  PDFName,
  PDFNull,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from "@cantoo/pdf-lib";
import { Refused } from "./job.js";
import type { Source } from "./source.js";

export const name = (text: string) => PDFName.of(text);
/** Tell where a page stands in its document: the result has its own. */
const LEFT = new Set(["Parent", "B", "StructParents", "DPart"].map(name));
/** Lists in which what leads nowhere is left out. */
const LISTS = new Set(["Kids", "Annots", "Fields"].map(name));
/** What a page has from the nodes over it. */
const INHERITED = ["Resources", "MediaBox", "CropBox", "Rotate"].map(name);
/** Objects of a document as a whole: no page needs them. */
const WHOLE = new Set(["Pages", "Page", "Catalog", "StructTreeRoot", "StructElem"].map(name));
/** What a program keeps for itself (it may be the whole document), and where things stand in the
 * structure of the document, which the result does not have. */
const NEVER = new Set(["PieceInfo", "StructParent", "SD"].map(name));
/** What a picture or a drawing says of itself, and others that stand for it: a copy that is to hold
 * only what is seen goes without. */
const UNSEEN = new Set([...NEVER, ...["Metadata", "AF", "OPI", "Alternates"].map(name)]);
/** Say what a dictionary is. Without one, and read as nothing else, it is a list of things by names
 * that the document chose, such as its pictures: there these keys mean nothing. */
const KINDS = ["Type", "Subtype", "S"].map(name);
/** Colours that are used without being named. */
const UNNAMED = ["DefaultGray", "DefaultRGB", "DefaultCMYK"].map(name);
const OWN = new Set([name("Resources")]);
const SIFTED = new Set([...LEFT, ...OWN]);
const NAMES = /\/([^\0\t\n\f\r ()<>[\]{}/%]+)/g;

export class Copy {
  /** source -> copy */
  readonly #made = new Map<PDFRef, PDFRef>();
  readonly #left = new Set<PDFRef>();
  readonly #waiting: [PDFObject, PDFRef][] = [];
  readonly #from: Source;
  readonly #to: PDFContext;
  /** Some pages are left out, or it was asked for: what is shared with them is sifted. */
  readonly some: boolean;
  readonly #never: ReadonlySet<PDFName>;
  /** The copies of the chosen pages, in their order. */
  readonly pages: PDFRef[] = [];

  /** `chosen`: the pages by their place, from 0; one may be there twice. */
  constructor(from: Source, to: PDFContext, chosen: readonly number[], sifted = false) {
    this.#from = from;
    this.#to = to;
    this.#never = sifted ? UNSEEN : NEVER;
    for (const at of chosen) {
      const ref = to.nextRef();
      this.pages.push(ref);
      const its = from.pages[at]?.ref;
      if (its && !this.#made.has(its)) this.#made.set(its, ref);
    }
    const kept = new Set(chosen);
    this.some = sifted || kept.size < from.pages.length;
    const shown = new Set(chosen.flatMap((at) => from.annotations(at)));
    from.pages.forEach(({ ref }, at) => {
      if (kept.has(at)) return;
      if (ref) this.#left.add(ref);
      for (const a of from.annotations(at)) if (!shown.has(a)) this.#left.add(a);
    });
  }

  /** Leaves an object out, and whatever leads to it. */
  leave(ref: PDFRef) {
    this.#left.add(ref);
  }
  isLeft = (ref: PDFRef) => this.#left.has(ref);
  /** Is it in the result already? */
  has = (object: PDFObject) => object instanceof PDFRef && this.#made.has(object);

  /** Copies the chosen pages, each turned by `turns` degrees more, into the tree at `parent`. */
  copyPages(chosen: readonly number[], parent: PDFRef, turns: (at: number) => number) {
    chosen.forEach((at, i) => {
      const page = this.#from.pages[at];
      const ref = this.pages[i];
      if (!page || !ref) return;
      const copy = this.#dict(page.dict, this.some ? SIFTED : LEFT);
      const resources = this.#from.dict(page.inherited.get(name("Resources")));
      if (this.some && resources)
        copy.set(name("Resources"), this.#used(resources, this.#drawnOn(page.dict)));
      for (const key of INHERITED) {
        const value = page.inherited.get(key);
        if (!copy.has(key) && value) copy.set(key, this.value(value));
      }
      const turn = (((this.#from.turnOf(at) + turns(at)) % 360) + 360) % 360;
      copy.delete(name("Rotate"));
      if (turn) copy.set(name("Rotate"), this.#to.obj(turn));
      copy.set(name("Parent"), parent);
      this.#to.assign(ref, copy);
    });
    this.done();
  }

  /** Copies what was come across meanwhile. */
  done() {
    for (let next = this.#waiting.pop(); next; next = this.#waiting.pop())
      this.#to.assign(next[1], this.value(next[0]));
  }

  /** The copy of an object; null for one left out. */
  value(object: PDFObject): PDFObject {
    if (object instanceof PDFRef) return this.#ref(object);
    if (object instanceof PDFDict) {
      // a font whose letters are drawings
      const letters = this.#from.dict(object.get(name("CharProcs")));
      return letters ? this.#sifted(object, letters.values()) : this.#dict(object);
    }
    if (object instanceof PDFArray) return this.#array(object, false);
    if (object instanceof PDFRawStream)
      return PDFRawStream.of(this.#sifted(object.dict, [object]), object.contents);
    // one the library could not read
    if (object instanceof PDFStream || object instanceof PDFInvalidObject) return PDFNull;
    return object;
  }

  #ref(ref: PDFRef): PDFObject {
    const made = this.#made.get(ref);
    if (made) return made;
    if (this.#left.has(ref)) return PDFNull;
    const object = this.#from.context.lookup(ref);
    if (!object) return PDFNull;
    if (object instanceof PDFDict) {
      const type = object.get(name("Type"));
      if (type instanceof PDFName && WHOLE.has(type)) return PDFNull;
    }
    const copy = this.#to.nextRef();
    this.#made.set(ref, copy);
    this.#waiting.push([object, copy]);
    return copy;
  }

  #dict(dict: PDFDict, without?: ReadonlySet<PDFName>): PDFDict {
    const copy = this.#to.obj({});
    const names = !without && !KINDS.some((key) => dict.has(key));
    for (const [key, value] of dict.entries()) {
      if (names && !LISTS.has(key)) {
        copy.set(key, this.value(value));
        continue;
      }
      if (without?.has(key) || this.#never.has(key)) continue;
      if (key === name("Dest") || (key === name("D") && this.#goesTo(dict))) {
        const target = this.target(value);
        if (target) copy.set(key, target);
        continue;
      }
      // an action that leads to a page left out does nothing
      if (key === name("A")) {
        const action = this.#from.context.lookup(value);
        if (action instanceof PDFDict && this.#goesTo(action)) {
          const to = action.get(name("D"));
          if (!to || !this.target(to)) continue;
        }
      }
      const list = LISTS.has(key) ? this.#from.context.lookup(value) : undefined;
      copy.set(key, list instanceof PDFArray ? this.#array(list, true) : this.value(value));
    }
    return copy;
  }

  // ---- what a page uses of its resources ----
  // Many programs give all pages one list of every picture and font of the document: whole, it would
  // take those of the pages left out along.

  /** The copy of `its`, with those of its resources that `drawings` name; `its` may be among them. */
  #sifted(its: PDFDict, drawings: PDFObject[]): PDFDict {
    const resources = this.some && this.#from.dict(its.get(name("Resources")));
    if (!resources) return this.#dict(its);
    const copy = this.#dict(its, OWN);
    copy.set(name("Resources"), this.#used(resources, drawings));
    return copy;
  }

  /** What draws a page: its contents, and how its notes and fields look. */
  #drawnOn(page: PDFDict): PDFObject[] {
    const contents = page.get(name("Contents"));
    const its = this.#from.context.lookup(contents);
    const found = its instanceof PDFArray ? its.asArray() : contents ? [contents] : [];
    for (const annotation of this.#from.list(page.get(name("Annots")))) {
      const looks = this.#from.dict(this.#from.dict(annotation)?.get(name("AP")))?.values() ?? [];
      // one look, or one for each state
      for (const look of looks) found.push(look, ...(this.#from.dict(look)?.values() ?? []));
    }
    return found;
  }

  /** The resources that are named in `drawings`, or in what these name that has none of its own. */
  #used(resources: PDFDict, drawings: PDFObject[]): PDFDict {
    const kinds = new Map(
      resources.entries().map(([kind, value]) => [kind, this.#from.dict(value)] as const),
    );
    const used = new Set<PDFName>();
    const seen = new Set<PDFObject>();
    const waiting = [...drawings];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const drawing = this.#from.context.lookup(next);
      if (!(drawing instanceof PDFRawStream) || seen.has(drawing)) continue;
      seen.add(drawing);
      // one with resources of its own is sifted where it is copied
      const own = this.#from.dict(drawing.dict.get(name("Resources")));
      if (own && own !== resources) continue;
      const text = this.#from.unpacked(drawing);
      if (text === undefined) throw new Refused("damaged");
      for (const [, word = ""] of text.matchAll(NAMES)) {
        const key = name(word);
        if (used.has(key)) continue;
        used.add(key);
        const has = (kind: string) => kinds.get(name(kind))?.get(key);
        const state = this.#from.dict(has("ExtGState"));
        const mask = this.#from.dict(state?.get(name("SMask")))?.get(name("G"));
        for (const drawn of [has("XObject"), has("Pattern"), mask]) {
          const its = drawn && this.#from.context.lookup(drawn);
          if (its instanceof PDFRawStream && its.dict.get(name("Subtype")) !== name("Image"))
            waiting.push(its);
        }
        for (const each of [has("Font"), this.#from.list(state?.get(name("Font")))[0]]) {
          const font = this.#from.dict(each);
          if (font && !font.has(name("Resources")))
            waiting.push(...(this.#from.dict(font.get(name("CharProcs")))?.values() ?? []));
        }
      }
    }
    const copy = this.#to.obj({});
    for (const [kind, its] of kinds) {
      const all = resources.get(kind) as PDFObject;
      if (!its) {
        copy.set(kind, this.value(all));
        continue;
      }
      const group = this.#to.obj({});
      const named = its.keys().length < used.size ? its.keys().filter((k) => used.has(k)) : used;
      for (const key of [...named, ...UNNAMED]) {
        const value = its.get(key);
        if (value && !group.has(key)) group.set(key, this.value(value));
      }
      copy.set(kind, group);
    }
    return copy;
  }

  #array(array: PDFArray, sifted: boolean): PDFArray {
    const copy = this.#to.obj([]);
    for (const each of array.asArray()) {
      const value = this.value(each);
      if (!sifted || value !== PDFNull) copy.push(value);
    }
    return copy;
  }

  #goesTo = (dict: PDFDict) => this.#from.context.lookup(dict.get(name("S"))) === name("GoTo");

  /** Where a link or a bookmark leads, in the result; undefined when that page was left out. */
  target(to: PDFObject): PDFArray | undefined {
    const place = this.#from.placeOf(to);
    const page = place && this.#made.get(place.page);
    if (!place || !page || this.#left.has(place.page)) return undefined;
    const copy = this.#to.obj([]);
    copy.push(page);
    for (const each of place.rest) copy.push(this.value(each));
    return copy;
  }
}
