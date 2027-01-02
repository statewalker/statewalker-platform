// A PDF made smaller: its pictures have no more pixels than its pages show, written as JPEG of a
// chosen quality; streams nothing packed are packed; what nothing leads to is left out. Text, links,
// forms and the rest stay what they are. A picture that is not surely kept right is left alone.

import {
  PDFArray,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from "@cantoo/pdf-lib";
import { name } from "./copy.js";
import type { Level } from "./job.js";
import { type Jpeg, jpegInfo, type Pixels } from "./jpeg.js";
import { PIXELS } from "./limits.js";
import { scaled } from "./pixels.js";
import { type Place, shown } from "./shown.js";
import type { Source } from "./source.js";

/** For each level: the dots an inch of a page has at most, and the quality of a JPEG. */
const LEVELS: Record<Level, { dots: number; quality: number }> = {
  small: { dots: 110, quality: 45 },
  medium: { dots: 150, quality: 62 },
  high: { dots: 220, quality: 78 },
};
/** Less is not worth a loss. */
const SMALL = 10_000;
/** A picture is replaced when the new one is this much smaller: one that was JPEG already, and one
 * that had lost nothing, whose sharp lines JPEG blurs while it gains little. */
const GAIN = { jpeg: 0.85, whole: 0.5 };

export async function compress(source: Source, level: Level, jpeg: () => Promise<Jpeg>) {
  const { context, document } = source;
  const { dots, quality } = LEVELS[level];
  const { found: reached, all } = reach(source);
  for (const [ref] of context.enumerateIndirectObjects())
    if (!reached.has(ref)) context.delete(ref);

  const masks = new Set<PDFObject | undefined>();
  const streams = [...reached].flatMap((ref) => {
    const its = context.lookup(ref);
    return its instanceof PDFRawStream ? [[ref, its] as const] : [];
  });
  for (const [, { dict }] of streams)
    for (const key of ["SMask", "Mask"]) masks.add(dict.get(name(key)));
  const places = shown(source, all);

  for (const [ref, stream] of streams) {
    const { dict, contents } = stream;
    if (is(context, dict, "Subtype", "Image")) {
      if (contents.length < SMALL || masks.has(ref)) continue;
      const made = await smaller(source, stream, places.get(stream), { dots, quality }, jpeg);
      if (made) context.assign(ref, made);
    } else if (
      !dict.has(name("Filter")) &&
      contents.length > 200 &&
      !is(context, dict, "Type", "Metadata")
    ) {
      // as it is written: what a document says of itself is read without unpacking
      const packed = context.flateStream(contents);
      for (const [key, value] of dict.entries())
        if (key !== name("Length") && key !== name("DL")) packed.dict.set(key, value);
      if (packed.contents.length < contents.length) context.assign(ref, packed);
    }
  }
  return saved(document);
}

/** A document's bytes, its small objects packed, where its kind (PDF/A-1) allows it. */
export async function saved(document: PDFDocument): Promise<Uint8Array> {
  const save = (useObjectStreams: boolean) =>
    document.save({
      useObjectStreams,
      addDefaultPage: false,
      updateFieldAppearances: false,
      objectsPerTick: Number.POSITIVE_INFINITY,
    });
  return save(true).catch(() => save(false));
}

const is = (context: PDFContext, dict: PDFDict, key: string, value: string) =>
  context.lookup(dict.get(name(key))) === name(value);

/** All that the document leads to. What a program keeps for itself, and small pictures of the pages,
 * are taken out on the way. */
export function reach({ context, catalog, pages }: Source) {
  const found = new Set<PDFRef>();
  const all: (PDFDict | PDFRawStream)[] = [];
  for (const { dict } of pages) dict.delete(name("Thumb"));
  // the lists of pictures, fonts and so on have any names
  for (const dict of [catalog, ...pages.map((page) => page.dict)]) dict.delete(name("PieceInfo"));
  const { Root, Info } = context.trailerInfo;
  const waiting = [Root, Info].filter((o) => o !== undefined) as PDFObject[];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (next instanceof PDFRef) {
      if (found.has(next)) continue;
      found.add(next);
      const its = context.lookup(next);
      if (its) waiting.push(its);
    } else if (next instanceof PDFArray) for (const each of next.asArray()) waiting.push(each);
    else {
      const dict = next instanceof PDFStream ? next.dict : next;
      if (!(dict instanceof PDFDict)) continue;
      if (is(context, dict, "Subtype", "Form")) dict.delete(name("PieceInfo"));
      all.push(next instanceof PDFRawStream ? next : dict);
      for (const value of dict.values()) waiting.push(value);
    }
  }
  return { found, all };
}

/** The picture written anew, when that is surely the same picture and much smaller. */
export async function smaller(
  source: Source,
  stream: PDFRawStream,
  place: Place | undefined,
  { dots = 0, quality }: { dots?: number; quality: number },
  jpeg: () => Promise<Jpeg>,
): Promise<PDFRawStream | undefined> {
  const { context } = source;
  const { dict, contents } = stream;
  const at = (key: string) => context.lookup(dict.get(name(key)));
  const colours = coloursOf(source, at("ColorSpace"));
  const mask = context.lookup(dict.get(name("SMask")));
  // each pixel has its own in a mask mixed in before; colours that are left out, or read otherwise
  const bound =
    (mask instanceof PDFStream && mask.dict.has(name("Matte"))) ||
    at("Mask") instanceof PDFArray ||
    dict.has(name("Decode")) ||
    at("ImageMask")?.toString() === "true";
  if (!colours || bound) return undefined;
  const filters = source.filtersOf(dict);
  const filter = filters.length === 1 ? filters[0] : undefined;
  const wasJpeg = filter === "DCTDecode";
  let pixels: Pixels | undefined;
  if (wasJpeg) {
    const info = jpegInfo(contents);
    if (!info || info.colours !== colours || dict.has(name("DecodeParms"))) return undefined;
    if (info.width * info.height > PIXELS) return undefined;
    pixels = (await jpeg()).decode(contents);
  } else if (filter === "FlateDecode" || !filters.length) {
    const [width, height, bits] = ["Width", "Height", "BitsPerComponent"].map((key) => {
      const its = at(key);
      return its instanceof PDFNumber ? its.asNumber() : 0;
    }) as [number, number, number];
    if (bits !== 8 || !width || !height || width * height > PIXELS) return undefined;
    pixels = wholePixels(source, stream, width, height, colours);
  }
  if (!pixels) return undefined;
  const { width, height } = pixels;
  const part = place ? (Math.max(place.width / width, place.height / height) / 72) * dots : 1;
  const fewer = scaled(pixels, Math.ceil(Math.max(width, height) * part));
  const made = (await jpeg()).encode(fewer, quality, colours === 1);
  if (!made) return undefined;
  if (made.length > contents.length * (wasJpeg ? GAIN.jpeg : GAIN.whole)) return undefined;
  const its = dict.clone(context);
  for (const key of ["DecodeParms", "Length", "DL"]) its.delete(name(key));
  its.set(name("Filter"), name("DCTDecode"));
  its.set(name("BitsPerComponent"), context.obj(8));
  its.set(name("Width"), context.obj(fewer.width));
  its.set(name("Height"), context.obj(fewer.height));
  return PDFRawStream.of(its, made);
}

/** How many colours a pixel has: 1 or 3; undefined for those JPEG does not keep. */
function coloursOf(source: Source, space: PDFObject | undefined): 1 | 3 | undefined {
  const [kind, more] =
    space instanceof PDFArray ? space.asArray().map((o) => source.context.lookup(o)) : [space];
  if (kind === name("DeviceRGB") || kind === name("CalRGB")) return 3;
  if (kind === name("DeviceGray") || kind === name("CalGray")) return 1;
  if (kind !== PDFName.of("ICCBased") || !(more instanceof PDFStream)) return undefined;
  const count = source.context.lookup(more.dict.get(name("N")));
  const its = count instanceof PDFNumber ? count.asNumber() : 0;
  return its === 1 || its === 3 ? its : undefined;
}

/** The pixels of a picture that had lost nothing. */
function wholePixels(
  source: Source,
  stream: PDFRawStream,
  width: number,
  height: number,
  colours: number,
): Pixels | undefined {
  const bytes = source.bytesOf(stream, width * colours, colours);
  if (!bytes || bytes.length < width * height * colours) return undefined;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, from = 0, to = 0; i < width * height; i++, from += colours, to += 4) {
    data[to] = bytes[from] as number;
    data[to + 1] = bytes[colours === 3 ? from + 1 : from] as number;
    data[to + 2] = bytes[colours === 3 ? from + 2 : from] as number;
    data[to + 3] = 255;
  }
  return { width, height, data };
}
