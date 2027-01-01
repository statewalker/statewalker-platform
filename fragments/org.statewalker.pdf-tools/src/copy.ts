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
import type { Source } from "./source.js";

export const name = (text: string) => PDFName.of(text);
/** Tell where a page stands in its document: the result has its own. */
const LEFT = new Set(["Parent", "B", "StructParents"].map(name));
/** Lists in which what leads nowhere is left out. */
const LISTS = new Set(["Kids", "Annots", "Fields"].map(name));
/** What a page has from the nodes over it. */
const INHERITED = ["Resources", "MediaBox", "CropBox", "Rotate"].map(name);
/** Objects of a document as a whole: no page needs them. */
const WHOLE = new Set(["Pages", "Page", "Catalog"].map(name));

export class Copy {
  /** source -> copy */
  readonly #made = new Map<PDFRef, PDFRef>();
  readonly #left = new Set<PDFRef>();
  readonly #waiting: [PDFObject, PDFRef][] = [];
  readonly #from: Source;
  readonly #to: PDFContext;
  /** The copies of the chosen pages, in their order. */
  readonly pages: PDFRef[] = [];

  /** `chosen`: the pages by their place, from 0; one may be there twice. */
  constructor(from: Source, to: PDFContext, chosen: readonly number[]) {
    this.#from = from;
    this.#to = to;
    for (const at of chosen) {
      const ref = to.nextRef();
      this.pages.push(ref);
      const its = from.pages[at]?.ref;
      if (its && !this.#made.has(its)) this.#made.set(its, ref);
    }
    const kept = new Set(chosen);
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

  /** Copies the chosen pages, each turned by `turns` degrees more, into the tree at `parent`. */
  copyPages(chosen: readonly number[], parent: PDFRef, turns: (at: number) => number) {
    chosen.forEach((at, i) => {
      const page = this.#from.pages[at];
      const ref = this.pages[i];
      if (!page || !ref) return;
      const copy = this.#dict(page.dict, LEFT);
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
    if (object instanceof PDFDict) return this.#dict(object);
    if (object instanceof PDFArray) return this.#array(object, false);
    if (object instanceof PDFRawStream)
      return PDFRawStream.of(this.#dict(object.dict), object.contents);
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
    for (const [key, value] of dict.entries()) {
      if (without?.has(key) || key === name("StructParent")) continue;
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
