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
import { bareJpeg, bareJpx } from "./bare.js";
import { type Blackened, blacken, Pages, same } from "./blacked.js";
import { Build } from "./build.js";
import { smaller } from "./compress.js";
import { name } from "./copy.js";
import { Words } from "./found.js";
import { Refused, type Report, type Task } from "./job.js";
import type { Jpeg } from "./jpeg.js";
import type { Limits } from "./limits.js";
import { written } from "./page-list.js";
import { textsOf } from "./shown.js";
import { latin, Source, textOf } from "./source.js";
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
  const unseen = beneath(source);
  for (const [at, { any, texts }] of unseen.entries()) {
    // neither is cut, so what it shows goes only with the page's drawing
    if (any && black.boxes.get(at)?.length) black.pictures.add(at);
    if (texts && !black.unread.includes(at + 1)) black.unread.push(at + 1);
  }
  black.unread.sort((a, b) => a - b);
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
  const were = await open(bytes);
  for (let again = false; ; again = true) {
    const pictures = new Map<number, Picture>();
    for (const at of black.pictures) {
      const drawn = were.on(at, (page) => {
        page.clear();
        page.unlink();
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
    const made = await built(await Source.open(cut, limits), its, pictures, photos, jpeg);
    if (made.length > limits.made) throw new Refused("too-large");
    const wrong = await stillIn(made, were, its, black, open, limits);
    if (!wrong.length) {
      report.unread = written(black.unread.sort((a, b) => a - b));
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
  return [...textsIn(its), ...textsIn(action)].some((text) => words.hasAny(text));
};

/** How many of a document's bookmarks, links and properties have one of the words. */
function beside(source: Source, words: Words): number {
  let found = 0;
  const count = (marks: ReturnType<Source["bookmarks"]>) => {
    for (const { title, kids } of marks) {
      if (words.hasAny(textOf(title) ?? "")) found++;
      count(kids);
    }
  };
  count(source.bookmarks());
  for (const text of textsIn(source.info)) if (words.hasAny(text)) found++;
  // what a field says is seen on its page
  for (const { dict } of source.pages)
    for (const note of source.list(dict.get(name("Annots"))))
      if (!is(source, note, "Subtype", "Widget") && isSaid(source, note, words)) found++;
  const metadata = source.context.lookup(source.catalog.get(name("Metadata")));
  if (metadata instanceof PDFRawStream && words.has(utf8(source.unpacked(metadata)))) found++;
  return found;
}

/** A photo without what it says of itself; undefined when it is none. */
function bare(source: Source, photo: PDFRawStream, words: Words): PDFRawStream | undefined {
  const { context } = source;
  const filters = source.filtersOf(photo.dict);
  const how = /^(DCT|JPX)/.exec(filters.at(-1) ?? "")?.[1];
  if (!how) return undefined;
  const dict = photo.dict.clone();
  let bytes: Uint8Array | undefined = photo.contents;
  if (filters.length > 1) {
    const params = source.list(dict.get(name("DecodeParms")));
    dict.set(name("Filter"), context.obj(filters.slice(0, -1)));
    dict.set(name("DecodeParms"), context.obj(params.slice(0, -1)));
    const text = source.unpacked(PDFRawStream.of(dict, bytes));
    bytes = text === undefined ? undefined : Uint8Array.from(text, (c) => c.charCodeAt(0));
    dict.set(name("Filter"), name(filters.at(-1) as string));
    dict.delete(name("DecodeParms"));
    if (params.at(-1)) dict.set(name("DecodeParms"), params.at(-1) as PDFObject);
  }
  const made = bytes && (how === "DCT" ? bareJpeg(bytes) : bareJpx(bytes));
  if (!made) {
    // a broken one stays as it is, unless it says one
    if (!bytes || words.hasAny(utf8(latin(bytes)))) throw new Refused("still-there");
    return undefined;
  }
  dict.delete(name("Length"));
  return PDFRawStream.of(dict, made);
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
  for (const [ref, object] of context.enumerateIndirectObjects())
    if (object instanceof PDFRawStream) {
      const made = bare(source, object, words);
      if (made) context.assign(ref, made);
    }
  const without = (object: PDFObject): PDFObject => {
    const text = textOf(context.lookup(object));
    if (text === undefined || !words.hasAny(text)) return object;
    const without = words.without(text, INSTEAD);
    return PDFHexString.fromText(words.hasAny(without) ? INSTEAD : without);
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

/** For each page: does it have patterns or masks, which are drawings that PDFium neither reads nor
 * cuts, and do these have texts? */
function beneath(source: Source): { any: boolean; texts: boolean }[] {
  const known = new Map<PDFDict, { any: boolean; texts: boolean }>();
  const look = (resources: PDFDict | undefined, within: boolean, seen: Set<PDFObject>) => {
    const its = { any: false, texts: false };
    if (!resources || seen.has(resources)) return its;
    seen.add(resources);
    const add = (drawing: PDFObject | undefined, unseen: boolean) => {
      const stream = source.context.lookup(drawing);
      if (!(stream instanceof PDFRawStream) || isPicture(source, stream.dict)) return;
      if (seen.has(stream)) return;
      seen.add(stream);
      its.any ||= unseen;
      // one that can't be followed may have some
      if (unseen && textsOf(source.unpacked(stream) ?? "(")?.drawn.length !== 0) its.texts = true;
      const more = look(source.dict(stream.dict.get(name("Resources"))), unseen, seen);
      its.any ||= more.any;
      its.texts ||= more.texts;
    };
    const all = (kind: string) => source.dict(resources.get(name(kind)))?.values() ?? [];
    for (const pattern of all("Pattern")) add(pattern, true);
    for (const state of all("ExtGState"))
      add(source.dict(source.dict(state)?.get(name("SMask")))?.get(name("G")), true);
    for (const form of all("XObject")) add(form, within);
    return its;
  };
  return source.pages.map(({ dict, inherited }) => {
    const resources = source.dict(inherited.get(name("Resources")));
    const notes = source.list(dict.get(name("Annots"))).flatMap((note) => {
      const look = source.dict(source.dict(source.dict(note)?.get(name("AP")))?.get(name("N")));
      // one look, or one for each state
      const its = [look, ...(look?.values() ?? []).map((each) => source.dict(each))];
      return its.map((each) => source.dict(each?.get(name("Resources"))));
    });
    const found = { any: false, texts: false };
    for (const each of [resources, ...notes]) {
      if (!each) continue;
      const its = known.get(each) ?? look(each, false, new Set());
      known.set(each, its);
      found.any ||= its.any;
      found.texts ||= its.texts;
    }
    return found;
  });
}

// ---- is it gone? ----

/** The pages (from 0) of a new file that are not what they have to be: a word, or something in a
 * black box, can still be read there, or it looks otherwise than `were` beside the boxes. Throws
 * when a word is anywhere else. */
async function stillIn(
  made: Uint8Array,
  were: Pages,
  words: Words,
  black: Blackened,
  open: (bytes: Uint8Array) => Promise<Pages>,
  limits: Limits,
): Promise<number[]> {
  const { left, boxes, pictures, unread } = black;
  const pages = await open(made);
  const wrong = new Set<number>();
  for (let at = 0; at < pages.count; at++)
    pages.on(at, (page) => {
      const here = pictures.has(at) ? undefined : boxes.get(at);
      if (words.in(page.letters()).length > (left[at] ?? 0)) wrong.add(at);
      else if (here && (page.saysIn(here) || !were.on(at, (was) => same(was, page, black, at))))
        wrong.add(at);
    });
  const source = await Source.open(made, limits);
  // a drawing may be on a page that keeps some of the words, and on one that has none
  const seen = [new Map<PDFObject, Said>(), new Map<PDFObject, Said>()] as const;
  for (const [at, { dict }] of source.pages.entries()) {
    const its = drawingSays(source, dict, words, !left[at], seen[left[at] ? 0 : 1]);
    if (its) wrong.add(at);
    // it was not found where it is seen, so no box is over it: a person has to look
    if (its === "drawn" && !unread.includes(at + 1)) unread.push(at + 1);
  }
  for (const [, object] of source.context.enumerateIndirectObjects()) {
    if (seen.some((its) => its.has(object))) continue;
    if (says(source, object, words)) throw new Refused("still-there");
  }
  return [...wrong];
}

/** Does an object that is no drawing of a page say one of the words? */
function says(source: Source, object: PDFObject, words: Words): boolean {
  for (const text of textsIn(object)) if (words.hasAny(text)) return true;
  if (!(object instanceof PDFRawStream) || !isSaying(source, object.dict)) return false;
  const text = source.unpacked(object) ?? "";
  return !isLetters(text) && (words.hasAny(text) || words.hasAny(utf8(text)));
}

/** Where a drawing says one: where it is seen, or only beside that. */
type Said = "drawn" | "aside" | undefined;
/** Do the drawings of a page, and all they name, hold a word that reading the page does not find?
 * `drawn`: what is drawn counts too, for a page that may have none of them. `seen`: what was looked
 * at, and what came of it. */
function drawingSays(
  source: Source,
  page: PDFDict,
  words: Words,
  drawn: boolean,
  seen: Map<PDFObject, Said>,
): Said {
  const { context } = source;
  let found: Said;
  const here = new Set<PDFObject>();
  const contents = page.get(name("Contents"));
  const waiting = [contents, page.get(name("Resources"))];
  // what is drawn without saying so itself: a page's contents, a font's letters, a mask
  const drawings = new Set([context.lookup(contents)]);
  const draws = (its: readonly PDFObject[]) => {
    for (const each of its) drawings.add(context.lookup(each));
  };
  draws(source.list(contents));
  while (waiting.length) {
    const its = context.lookup(waiting.pop());
    if (!its || here.has(its)) continue;
    here.add(its);
    const dict = its instanceof PDFStream ? its.dict : its;
    if (dict instanceof PDFDict) {
      waiting.push(...dict.values());
      draws(source.dict(dict.get(name("CharProcs")))?.values() ?? []);
      const mask = source.dict(dict.get(name("SMask")))?.get(name("G"));
      if (mask) draws([mask]);
    } else if (dict instanceof PDFArray) waiting.push(...dict.asArray());
    if (!seen.has(its)) seen.set(its, itself(its));
    const known = seen.get(its);
    if (known && found !== "drawn") found = known;
  }
  return found;

  function itself(its: PDFObject): Said {
    const dict = its instanceof PDFStream ? its.dict : its;
    if (dict instanceof PDFDict && !dict.has(name("FontName")))
      for (const value of dict.values())
        if (value instanceof PDFString || value instanceof PDFHexString)
          if (words.hasAny(value.decodeText())) return "aside";
    if (!(its instanceof PDFRawStream)) return undefined;
    if (!drawings.has(its) && !isDrawing(source, its.dict))
      return says(source, its, words) ? "aside" : undefined;
    const text = source.unpacked(its) ?? "";
    const texts = textsOf(text);
    // one that can't be followed may say anything
    if (!texts) return "drawn";
    if (drawn && words.has(texts.drawn.map(said).join(""))) return "drawn";
    if (words.hasAny(texts.aside.map(said).join(" "))) return "aside";
    return texts.pictures.some((its) => saysOfItself(its, words)) ? "aside" : undefined;
  }
}
/** Does a photo that stands in a drawing say one beside its pixels? */
function saysOfItself(photo: string, words: Words): boolean {
  if (!photo.startsWith("\xff\xd8") || !words.hasAny(photo)) return false;
  const bare = bareJpeg(Uint8Array.from(photo, (c) => c.charCodeAt(0)));
  return !bare || !words.hasAny(latin(bare));
}
const isPicture = ({ context }: Source, dict: PDFDict) =>
  context.lookup(dict.get(name("Subtype"))) === name("Image");
const isDrawing = ({ context }: Source, dict: PDFDict) =>
  context.lookup(dict.get(name("Subtype"))) === name("Form") || dict.has(name("PatternType"));
/** The numbers of a font's parts, of colours, of a table: no texts. */
const isNumbers = (dict: PDFDict) =>
  ["Length1", "N", "FunctionType", "ShadingType", "W"].some((key) => dict.has(name(key)));
/** Is it a text of some kind: neither a picture, nor a font, nor numbers? */
const isSaying = ({ context }: Source, dict: PDFDict) => {
  const kind = textOf(context.lookup(dict.get(name("Subtype")))) ?? "";
  return !/^(Image|Type1C|CIDFontType0C|OpenType)$/.test(kind) && !isNumbers(dict);
};
/** A font's own list of the letters it has: each is there once, whatever they spell. */
const isLetters = (text: string) => text.includes("begincmap");
const said = (token: string) =>
  (token.startsWith("(")
    ? PDFString.of(token.slice(1, -1))
    : PDFHexString.of(token.slice(1, -1).replace(/\s/g, ""))
  ).decodeText();
