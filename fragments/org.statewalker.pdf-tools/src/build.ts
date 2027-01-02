// A PDF made of pages of others. Beside the pages it holds what belongs to them: their links, the
// bookmarks that lead to them, the fields of their forms and the layers they are drawn in.

import {
  type PDFArray,
  type PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  type PDFObject,
  PDFRef,
} from "@cantoo/pdf-lib";
import { Copy, name } from "./copy.js";
import { type Bookmark, type Source, textOf } from "./source.js";

/** How far a field is looked for above its box on a page. */
const DEEP = 50;

/** A bookmark of the result: to a page of it, or a title over others. */
interface Made {
  title: PDFObject;
  to?: PDFArray;
  kids: Made[];
}

export class Build {
  readonly #document: PDFDocument;
  readonly #to: PDFContext;
  readonly #pages: PDFRef[] = [];
  readonly #bookmarks: Made[] = [];
  readonly #fields: PDFRef[] = [];
  readonly #names = new Set<string>();
  #form?: PDFDict;
  #layers?: { all: PDFArray; off: PDFArray; order: PDFArray; locked: PDFArray };

  private constructor(document: PDFDocument) {
    this.#document = document;
    this.#to = document.context;
  }
  static async start() {
    return new Build(await PDFDocument.create({ updateMetadata: false }));
  }

  /** Adds pages of a document (from 0, in their order), turned by so many degrees more; `title`
   * names a bookmark over its own. */
  add(
    from: Source,
    chosen: readonly number[],
    {
      turn = () => 0,
      title,
      sifted = false,
      titled = (title) => title,
    }: {
      turn?: (at: number) => number;
      title?: string;
      /** Nothing is taken along that no page shows, though none is left out. */
      sifted?: boolean;
      /** What a bookmark is called in the result. */
      titled?: (title: PDFObject) => PDFObject;
    } = {},
  ) {
    const copy = new Copy(from, this.#to, chosen, sifted);
    const fields = this.#fieldsOn(from, copy, chosen);
    copy.copyPages(chosen, this.#tree(), turn);
    this.#pages.push(...copy.pages);
    this.#addFields(from, copy, fields);
    this.#addLayers(from, copy);
    const own = from.bookmarks().flatMap((b) => made(b, copy, titled));
    const [first] = copy.pages;
    if (title === undefined) this.#bookmarks.push(...own);
    else if (first)
      this.#bookmarks.push({
        title: PDFHexString.fromText(title),
        to: this.#to.obj([first, name("Fit")]),
        kids: own,
      });
    copy.done();
  }

  /** The document's title, author and dates are those of `from`, and what its colours are meant for. */
  describe(from: Source) {
    const copy = new Copy(from, this.#to, []);
    if (from.info) this.#to.trailerInfo.Info = this.#to.register(copy.value(from.info));
    const colours = from.catalog.get(name("OutputIntents"));
    if (colours) this.#document.catalog.set(name("OutputIntents"), copy.value(colours));
    copy.done();
  }

  async bytes(): Promise<Uint8Array> {
    const { catalog } = this.#document;
    const tree = this.#to.lookup(this.#tree(), PDFDict);
    tree.set(name("Kids"), this.#to.obj(this.#pages));
    tree.set(name("Count"), this.#to.obj(this.#pages.length));
    if (this.#bookmarks.length) {
      const root = this.#to.nextRef();
      this.#to.assign(
        root,
        this.#to.obj({ Type: "Outlines", ...this.#row(this.#bookmarks, root) }),
      );
      catalog.set(name("Outlines"), root);
    }
    if (this.#form && this.#fields.length) {
      this.#form.set(name("Fields"), this.#to.obj(this.#fields));
      catalog.set(name("AcroForm"), this.#to.register(this.#form));
    }
    if (this.#layers) {
      const { all, off, order, locked } = this.#layers;
      catalog.set(
        name("OCProperties"),
        this.#to.obj({ OCGs: all, D: { OFF: off, Order: order, Locked: locked } }),
      );
    }
    return this.#document.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
      objectsPerTick: Number.POSITIVE_INFINITY,
    });
  }

  #tree = () => this.#document.catalog.get(name("Pages")) as PDFRef;

  /** A row of bookmarks under `parent`, closed: what the parent says of it. */
  #row(row: readonly Made[], parent: PDFRef): Record<string, PDFRef | number> {
    const refs = row.map(() => this.#to.nextRef());
    row.forEach(({ title, to, kids }, i) => {
      const ref = refs[i] as PDFRef;
      const [before, after] = [refs[i - 1], refs[i + 1]];
      const under = kids.length ? this.#row(kids, ref) : {};
      this.#to.assign(
        ref,
        this.#to.obj({
          Title: title,
          Parent: parent,
          ...(before ? { Prev: before } : {}),
          ...(after ? { Next: after } : {}),
          ...(to ? { Dest: to } : {}),
          ...under,
          ...(kids.length ? { Count: -kids.length } : {}),
        }),
      );
    });
    const [first] = refs;
    const last = refs.at(-1);
    return first && last ? { First: first, Last: last, Count: refs.length } : {};
  }

  // ---- forms ----

  /** The fields that have a box on a chosen page, by their topmost; what else these hold is left
   * out with its pages. */
  #fieldsOn(from: Source, copy: Copy, chosen: readonly number[]): PDFRef[] {
    const found = new Set<PDFRef>();
    for (const at of chosen)
      for (const box of from.annotations(at)) {
        if (from.context.lookup(from.dict(box)?.get(name("Subtype"))) !== name("Widget")) continue;
        let top = box;
        for (let i = 0; i < DEEP; i++) {
          const over = from.dict(top)?.get(name("Parent"));
          if (!(over instanceof PDFRef) || !from.dict(over)) break;
          top = over;
        }
        found.add(top);
      }
    const seen = new Set<PDFRef>();
    const keeps = (ref: PDFRef): boolean => {
      if (copy.isLeft(ref)) return false;
      if (seen.has(ref)) return true;
      seen.add(ref);
      const kids = from.list(from.dict(ref)?.get(name("Kids"))).filter((k) => k instanceof PDFRef);
      if (!kids.length) return true;
      // each is looked at, so that each that holds nothing is left out
      const any = kids.map(keeps).some(Boolean);
      if (!any) copy.leave(ref);
      return any;
    };
    return [...found].filter(keeps);
  }

  #addFields(from: Source, copy: Copy, fields: readonly PDFRef[]) {
    const form = from.dict(from.catalog.get(name("AcroForm")));
    if (!form || !fields.length) return;
    this.#form ??= this.#to.obj({});
    const refs = fields.map((f) => copy.value(f)).filter((f) => f instanceof PDFRef);
    const look = form.get(name("DA"));
    const resources = from.dict(form.get(name("DR")));
    copy.done();
    for (const ref of refs) {
      const field = this.#to.lookup(ref);
      if (!(field instanceof PDFDict)) continue;
      // two fields of one name would be one field
      const own = textOf(this.#to.lookup(field.get(name("T")))) ?? "";
      let its = own;
      for (let i = 2; this.#names.has(its); i++) its = `${own} ${i}`;
      this.#names.add(its);
      if (its !== own) field.set(name("T"), PDFHexString.fromText(its));
      if (look && !field.has(name("DA"))) field.set(name("DA"), copy.value(look));
      this.#fields.push(ref);
    }
    if (resources) this.#addResources(from, copy, resources);
    if (form.has(name("NeedAppearances")))
      this.#form.set(
        name("NeedAppearances"),
        copy.value(form.get(name("NeedAppearances")) as PDFObject),
      );
  }

  /** The fonts the fields are written with: those of the first document that has a name. */
  #addResources(from: Source, copy: Copy, resources: PDFDict) {
    const all = (this.#form?.get(name("DR")) as PDFDict | undefined) ?? this.#to.obj({});
    for (const kind of [name("Font"), name("Encoding")]) {
      const its = from.dict(resources.get(kind));
      if (!its) continue;
      const group = (all.get(kind) as PDFDict | undefined) ?? this.#to.obj({});
      for (const [key, each] of its.entries())
        if (!group.has(key)) group.set(key, copy.value(each));
      all.set(kind, group);
    }
    this.#form?.set(name("DR"), all);
  }

  // ---- layers ----

  /** Layers that are hidden stay so: without this, each would be seen. */
  #addLayers(from: Source, copy: Copy) {
    const its = from.dict(from.catalog.get(name("OCProperties")));
    const shown = from.dict(its?.get(name("D")));
    if (!its) return;
    // those nothing in the result is drawn in have gone with their pages
    const kept = (g: PDFObject) => !copy.some || copy.has(g);
    const groups = from.list(its.get(name("OCGs"))).filter(kept);
    this.#layers ??= {
      all: this.#to.obj([]),
      off: this.#to.obj([]),
      order: this.#to.obj([]),
      locked: this.#to.obj([]),
    };
    const on = new Set(from.list(shown?.get(name("ON"))));
    const off =
      from.context.lookup(shown?.get(name("BaseState"))) === name("OFF")
        ? groups.filter((g) => !on.has(g))
        : from.list(shown?.get(name("OFF")));
    const order =
      shown?.get(name("Order")) && !copy.some ? from.list(shown.get(name("Order"))) : groups;
    for (const [list, all] of [
      [groups, this.#layers.all],
      [off, this.#layers.off],
      [order, this.#layers.order],
      [from.list(shown?.get(name("Locked"))), this.#layers.locked],
    ] as const)
      for (const each of list) if (list === order || kept(each)) all.push(copy.value(each));
  }
}

/** A bookmark as the result has it: gone when neither it nor one under it leads to a page there. */
function made(
  { title, to, kids }: Bookmark,
  copy: Copy,
  titled: (title: PDFObject) => PDFObject,
): Made[] {
  const target = to && copy.target(to);
  const under = kids.flatMap((kid) => made(kid, copy, titled));
  if (!target && !under.length) return [];
  return [{ title: titled(title), kids: under, ...(target ? { to: target } : {}) }];
}
