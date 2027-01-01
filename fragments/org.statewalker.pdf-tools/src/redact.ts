// A PDF without some of its words, and without what stands in some areas. PDFium takes them out of
// the pages (blacked.ts); the file is then built anew of what its pages show and nothing else, so no
// earlier version, attachment, comment or hidden thing is taken along. What was made is opened and
// searched again: a page that still holds a word becomes a picture, and with a word anywhere else
// there is no file.

import {
  PDFArray,
  PDFDict,
  PDFHexString,
  type PDFObject,
  PDFRawStream,
  type PDFRef,
  PDFStream,
  PDFString,
} from "@cantoo/pdf-lib";
import { type Blackened, blacken, Pages } from "./blacked.js";
import { Build } from "./build.js";
import { smaller } from "./compress.js";
import { name } from "./copy.js";
import { Words } from "./found.js";
import { Refused, type Report, type Task } from "./job.js";
import type { Jpeg } from "./jpeg.js";
import type { Limits } from "./limits.js";
import { written } from "./page-list.js";
import { Source, textOf } from "./source.js";
import type { Made } from "./work.js";

/** What stands for a word in a title. */
export const INSTEAD = "█████";
/** A photo that is packed again, and a page that becomes a picture. */
const PHOTO = { quality: 90 };
const PICTURE = { dots: 200, quality: 85 };
interface Picture {
  jpeg: Uint8Array;
  pixels: { width: number; height: number };
  /** The page's, in points. */
  width: number;
  height: number;
}

export async function redact(
  bytes: Uint8Array,
  { words, whole, areas, matches, look }: Extract<Task, { do: "redact" }>,
  limits: Limits,
  module: WebAssembly.Module,
  jpeg: () => Promise<Jpeg>,
  take: (made: Made) => Promise<void>,
): Promise<number> {
  const its = new Words(words, whole);
  const open = (bytes: Uint8Array) => Pages.open(bytes, module, limits);
  const pages = await open(bytes);
  for (const { page } of areas)
    if (page < 1 || page > pages.count)
      throw new Refused("no-page", { page: String(page), count: pages.count });
  const chosen = look ? "none" : matches ? new Set(matches) : "all";
  const black = blacken(pages, its, areas, chosen);
  const source = await Source.open(bytes, limits);
  const all = written(Array.from({ length: pages.count }, (_, i) => i + 1));
  const report: Report = {
    matches: black.matches,
    found: black.found,
    beside: beside(source, its),
    missing: words.flatMap((word, i) =>
      black.seen.has(i) || beside(source, new Words([word], whole)) ? [] : [i],
    ),
    unread: written(black.unread),
    pictures: "",
  };
  if (matches?.some((number) => number > black.found))
    throw new Refused("nothing-found", { unread: report.unread });
  if (look) {
    await take({ part: 0, pages: all, count: pages.count, bytes: new Uint8Array(1), report });
    return pages.count;
  }
  if (!black.boxes.size || ![...black.boxes.values()].some((b) => b.length))
    if (!report.beside) throw new Refused("nothing-found", { unread: report.unread });

  const photos = [...source.context.enumerateIndirectObjects()].flatMap(([ref, object]) =>
    object instanceof PDFRawStream && source.filtersOf(object.dict).includes("DCTDecode")
      ? [ref]
      : [],
  );
  const cut = pages.bytes(limits);
  for (let again = false; ; again = true) {
    const pictures = new Map<number, Picture>();
    if (black.pictures.size) {
      const were = await open(bytes);
      for (const at of black.pictures) {
        const drawn = were.on(at, (page) => {
          page.clear();
          return { ...page.drawn(PICTURE.dots, black.boxes.get(at)), page };
        });
        const made = (await jpeg()).encode(drawn, PICTURE.quality);
        if (!made) throw new Refused("too-large");
        pictures.set(at, {
          jpeg: made,
          pixels: drawn,
          width: drawn.page.width,
          height: drawn.page.height,
        });
        black.left[at] = 0;
      }
    }
    const made = await built(await Source.open(cut, limits), its, pictures, photos, jpeg);
    if (made.length > limits.made) throw new Refused("too-large");
    const wrong = await stillIn(made, its, black, open, limits);
    if (!wrong.length) {
      report.pictures = written([...black.pictures].sort((a, b) => a - b).map((at) => at + 1));
      await take({ part: 0, pages: all, count: pages.count, bytes: made, report });
      return pages.count;
    }
    if (again) throw new Refused("still-there");
    for (const at of wrong) black.pictures.add(at);
  }
}

/** The texts of an object and all it holds itself: of a link, of what a document says of itself. */
function* textsIn(object: PDFObject | undefined): Generator<string> {
  if (object instanceof PDFString || object instanceof PDFHexString) yield object.decodeText();
  else if (object instanceof PDFDict) for (const its of object.values()) yield* textsIn(its);
  else if (object instanceof PDFArray) for (const its of object.asArray()) yield* textsIn(its);
  else if (object instanceof PDFStream) yield* textsIn(object.dict);
}

/** Has a link, or a note, one of the words: in what it says, or in where it leads? */
const isSaid = (source: Source, link: PDFObject, words: Words) => {
  const its = source.dict(link);
  if (!its) return false;
  const action = source.dict(its.get(name("A")));
  return [...textsIn(its), ...textsIn(action)].some((text) => words.has(text));
};

/** How many of a document's bookmarks, links and properties have one of the words. */
function beside(source: Source, words: Words): number {
  let found = 0;
  const count = (marks: ReturnType<Source["bookmarks"]>) => {
    for (const { title, kids } of marks) {
      if (words.has(textOf(title) ?? "")) found++;
      count(kids);
    }
  };
  count(source.bookmarks());
  for (const text of textsIn(source.info)) if (words.has(text)) found++;
  // what a field says is seen on its page
  for (const { dict } of source.pages)
    for (const note of source.list(dict.get(name("Annots"))))
      if (!is(source, note, "Subtype", "Widget") && isSaid(source, note, words)) found++;
  const metadata = source.context.lookup(source.catalog.get(name("Metadata")));
  if (metadata instanceof PDFRawStream && words.has(utf8(source.unpacked(metadata)))) found++;
  return found;
}

/** A new file of the pages, those in `pictures` as that. */
async function built(
  source: Source,
  words: Words,
  pictures: ReadonlyMap<number, Picture>,
  photos: readonly PDFRef[],
  jpeg: () => Promise<Jpeg>,
): Promise<Uint8Array> {
  const { context } = source;
  // PDFium writes a photo it cut without any loss, ten times as large
  for (const ref of photos) {
    const its = context.lookup(ref);
    if (!(its instanceof PDFRawStream) || source.filtersOf(its.dict).includes("DCTDecode"))
      continue;
    const made = await smaller(source, its, undefined, PHOTO, jpeg);
    if (made) context.assign(ref, made);
  }
  const without = (object: PDFObject): PDFObject => {
    const text = textOf(context.lookup(object));
    return text !== undefined && words.has(text)
      ? PDFHexString.fromText(words.without(text, INSTEAD))
      : object;
  };
  for (const [at, { dict, inherited }] of source.pages.entries()) {
    const picture = pictures.get(at);
    if (!picture) {
      const links = source
        .list(dict.get(name("Annots")))
        .filter((link) => !isSaid(source, link, words));
      dict.delete(name("Annots"));
      if (links.length) dict.set(name("Annots"), context.obj(links));
      for (const key of ["AA", "Metadata", "AF", "Thumb"]) dict.delete(name(key));
      continue;
    }
    inherited.clear();
    for (const key of dict.keys()) if (key !== name("Type")) dict.delete(key);
    const { jpeg, width, height, pixels } = picture;
    const image = context.register(
      PDFRawStream.of(
        context.obj({
          Type: "XObject",
          Subtype: "Image",
          Width: pixels.width,
          Height: pixels.height,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          Filter: "DCTDecode",
        }),
        jpeg,
      ),
    );
    // a page is read by what stands over it too
    inherited.set(name("MediaBox"), context.obj([0, 0, width, height]));
    inherited.set(name("Resources"), context.obj({ XObject: { Page: image } }));
    const drawing = context.stream(`q ${width} 0 0 ${height} 0 0 cm /Page Do Q`);
    dict.set(name("Contents"), context.register(drawing));
  }
  for (const layer of layersOf(source)) {
    const its = source.dict(layer);
    for (const [key, value] of its?.entries() ?? []) its?.set(key, without(value));
  }
  const { info } = source;
  for (const [key, value] of info?.entries() ?? []) info?.set(key, without(value));
  const build = await Build.start();
  build.add(
    source,
    source.pages.map((_, i) => i),
    { sifted: true, titled: without },
  );
  build.describe(source);
  return build.bytes();
}

const is = (source: Source, object: PDFObject, key: string, value: string) =>
  source.context.lookup(source.dict(object)?.get(name(key))) === name(value);
const layersOf = (source: Source) =>
  source.list(source.dict(source.catalog.get(name("OCProperties")))?.get(name("OCGs")));
const utf8 = (latin = "") =>
  new TextDecoder().decode(Uint8Array.from(latin, (letter) => letter.charCodeAt(0)));

// ---- is it gone? ----

/** The pages (from 0) of a new file on which a word, or something in a black box, can still be read.
 * Throws when one is anywhere else. */
async function stillIn(
  made: Uint8Array,
  words: Words,
  { left, boxes, pictures }: Blackened,
  open: (bytes: Uint8Array) => Promise<Pages>,
  limits: Limits,
): Promise<number[]> {
  const pages = await open(made);
  const wrong = new Set<number>();
  for (let at = 0; at < pages.count; at++)
    pages.on(at, (page) => {
      const found = words.in(page.letters()).length;
      const black = pictures.has(at) ? [] : boxes.get(at);
      if (found > (left[at] ?? 0) || (black?.length && page.saysIn(black))) wrong.add(at);
    });
  const source = await Source.open(made, limits);
  const seen = new Map<PDFObject, boolean>();
  for (const [at, { dict }] of source.pages.entries())
    if (drawingSays(source, dict, words, !left[at], seen)) wrong.add(at);
  for (const [, object] of source.context.enumerateIndirectObjects()) {
    if (seen.has(object)) continue;
    for (const text of textsIn(object)) if (words.has(text)) throw new Refused("still-there");
  }
  return [...wrong];
}

/** Texts, as a drawing has them. */
const TEXTS = /\(((?:\\[\s\S]|[^\\()])*)\)|<([\da-fA-F\s]+)>/g;
/** What is said of a part of a drawing, and not drawn: what it reads as, above all. */
const ASIDE = /<<(?:[^<>]|<[^<>]*>|<<[\s\S]*?>>)*>>\s*(?:BDC|DP)/g;

/** Do the drawings of a page, and all they name, hold a word that reading the page does not find?
 * `drawn`: what is drawn counts too, for a page that may have none of them. `seen`: what was looked
 * at, and what came of it. */
function drawingSays(
  source: Source,
  page: PDFDict,
  words: Words,
  drawn: boolean,
  seen: Map<PDFObject, boolean>,
): boolean {
  const { context } = source;
  let says = false;
  const here = new Set<PDFObject>();
  const waiting = [page.get(name("Contents")), page.get(name("Resources"))];
  for (let next = waiting.pop(); waiting.length || next; next = waiting.pop()) {
    const its = context.lookup(next);
    if (!its || here.has(its)) continue;
    here.add(its);
    const dict = its instanceof PDFStream ? its.dict : its;
    if (dict instanceof PDFDict) waiting.push(...dict.values());
    else if (dict instanceof PDFArray) waiting.push(...dict.asArray());
    const known = seen.get(its);
    if (known !== undefined) {
      says ||= known;
      continue;
    }
    let found = false;
    if (dict instanceof PDFDict && !dict.has(name("FontName")))
      for (const value of dict.values())
        if (value instanceof PDFString || value instanceof PDFHexString)
          found ||= words.has(value.decodeText());
    if (its instanceof PDFRawStream && isDrawing(source, its.dict)) {
      const text = source.unpacked(its) ?? "";
      if (!isLetters(text))
        for (const [aside] of text.matchAll(ASIDE)) found ||= words.has(said(aside).join(" "));
      if (drawn && !isLetters(text)) found ||= words.has(said(text.replace(ASIDE, "")).join(""));
    }
    seen.set(its, found);
    says ||= found;
  }
  return says;
}
/** Drawn things have no subtype but that of a form, and no length of a font's parts. */
const isDrawing = ({ context }: Source, dict: PDFDict) => {
  const kind = context.lookup(dict.get(name("Subtype")));
  return (!kind || kind === name("Form")) && !dict.has(name("Length1"));
};
/** A font's own list of the letters it has: each is there once, whatever they spell. */
const isLetters = (text: string) => text.includes("begincmap");
const said = (text: string) =>
  [...text.matchAll(TEXTS)].map(([, plain, hex]) =>
    (hex === undefined
      ? PDFString.of(plain ?? "")
      : PDFHexString.of(hex.replace(/\s/g, ""))
    ).decodeText(),
  );
