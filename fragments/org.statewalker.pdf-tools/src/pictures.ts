// Pictures made a PDF, one a page. A JPEG goes in as it is, so nothing of it is lost; a PNG goes in
// whole, with what is see-through in it.

import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
} from "@cantoo/pdf-lib";
import { type Paper, Refused } from "./job.js";
import { jpegInfo } from "./jpeg.js";
import { PIXELS } from "./limits.js";

/** In points, upright. */
const PAPERS: Record<Exclude<Paper, "picture">, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};
/** So many of a picture's pixels are an inch of a page of its own size. */
const DOTS = 150;
/** The longest side of a page that readers take, in points. */
const LONGEST = 14_400;

/** How a picture is laid so that it stands as its EXIF turn says: where its corner goes, and its
 * two sides, in parts of the place it gets. */
const LAID: Record<number, [number, number, number, number, number, number]> = {
  1: [1, 0, 0, 1, 0, 0],
  2: [-1, 0, 0, 1, 1, 0],
  3: [-1, 0, 0, -1, 1, 1],
  4: [1, 0, 0, -1, 0, 1],
  5: [0, -1, -1, 0, 1, 1],
  6: [0, -1, 1, 0, 0, 1],
  7: [0, 1, 1, 0, 0, 0],
  8: [0, 1, -1, 0, 1, 0],
};

export class Album {
  private constructor(readonly document: PDFDocument) {}
  static start = async () => new Album(await PDFDocument.create({ updateMetadata: false }));

  /** Adds a page with the picture as large as it fits, in the middle. */
  async add(bytes: Uint8Array, paper: Paper) {
    const { document } = this;
    const { ref, width, height, laid } = await embedded(document, bytes);
    const own = Math.min(72 / DOTS, LONGEST / Math.max(width, height));
    const upright = paper === "picture" ? [width * own, height * own] : PAPERS[paper];
    const [w = 0, h = 0] = paper !== "picture" && width > height ? [...upright].reverse() : upright;
    const page = document.addPage([w, h]);
    const scale = Math.min(w / width, h / height);
    const [wide, tall] = [width * scale, height * scale];
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(wide, 0, 0, tall, (w - wide) / 2, (h - tall) / 2),
      concatTransformationMatrix(...laid),
      drawObject(page.node.newXObject("Picture", ref)),
      popGraphicsState(),
    );
  }
}

/** A PNG or JPEG in a document: its size as it stands upright, and how it is laid for that in a
 * place of one by one. */
export async function embedded(document: PDFDocument, bytes: Uint8Array) {
  const jpeg = jpegInfo(bytes);
  const png = jpeg ? undefined : pngSize(bytes);
  const size = jpeg ?? png;
  if (!size?.width || !size.height) throw new Refused("bad-picture");
  // a PNG is unpacked to go in
  if (png && png.width * png.height > PIXELS) throw new Refused("too-large");
  const whole = jpeg ? bytes : await plainPng(bytes);
  const picture = await (jpeg ? document.embedJpg(whole) : document.embedPng(whole)).catch(() => {
    throw new Refused("bad-picture");
  });
  const turn = jpeg?.turn ?? 1;
  const [width, height] = turn > 4 ? [size.height, size.width] : [size.width, size.height];
  // written now, so that the file it came of can go
  await picture.embed();
  return { ref: picture.ref, width, height, laid: LAID[turn] as (typeof LAID)[number] };
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the mark of a PNG, then its first part, of 13 bytes: "IHDR"
  const starts = [0x89504e47, 0x0d0a1a0a, 13, 0x49484452];
  if (bytes.length < 33 || starts.some((each, i) => at.getUint32(i * 4) !== each)) return undefined;
  return { width: at.getUint32(16), height: at.getUint32(20) };
}

/** What a PNG's pixels are made of. Its other parts (texts, a colour profile) may be packed too. */
const PARTS = ["PLTE", "tRNS", "IDAT", "IEND"];
/** So much more than its size says may be in one. */
const SLACK = 65_536;
/** How many colours a pixel has, for each kind of PNG. */
const COLOURS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The seven passes of one that is drawn finer and finer: where each starts, and its steps. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** The PNG with its pixels alone, once they are known to unpack to no more than its size says: the
 * library has no limit of its own, and a small file can hold a very large one. */
async function plainPng(bytes: Uint8Array): Promise<Uint8Array> {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // with its first part, its size: the library would go by a second one
  const parts = [bytes.subarray(0, 33)];
  const data: Uint8Array[] = [];
  for (let i = 33; i + 12 <= bytes.length; ) {
    const length = at.getUint32(i);
    const kind = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    const end = i + 12 + length;
    if (end > bytes.length) break;
    if (PARTS.includes(kind)) parts.push(bytes.subarray(i, end));
    if (kind === "IDAT") data.push(bytes.subarray(i + 8, end - 4));
    if (kind === "IEND") break;
    i = end;
  }
  const [width, height] = [at.getUint32(16), at.getUint32(20)];
  const [bits = 8, kind = 6, , , fine] = bytes.subarray(24, 29);
  const row = (wide: number) =>
    wide ? 1 + Math.ceil((wide * bits * (COLOURS[kind] ?? 4)) / 8) : 0;
  let left = fine
    ? PASSES.reduce((all, [x, y, across, down]) => {
        const [w, h] = [Math.ceil((width - x) / across), Math.ceil((height - y) / down)];
        return all + row(Math.max(0, w)) * Math.max(0, h);
      }, 0)
    : row(width) * height;
  // some programs write a little more
  left += SLACK;
  const reader = inPieces(data).pipeThrough(new DecompressionStream("deflate")).getReader();
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      left -= next.value.length;
      if (left < 0) break;
    }
  } catch {
    // whether it can be read all the same is for the library to say: up to here it is not too much
  }
  if (left < 0) {
    await reader.cancel().catch(() => undefined);
    throw new Refused("bad-picture");
  }
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}

/** In pieces so small that what each unpacks to is small too: it is lost when the next is damaged. */
function inPieces(data: readonly Uint8Array[]): ReadableStream<Uint8Array<ArrayBuffer>> {
  const all = (function* () {
    for (const each of data)
      for (let i = 0; i < each.length; i += 4096) yield each.slice(i, i + 4096);
  })();
  return new ReadableStream({
    pull(to) {
      const next = all.next();
      if (next.done) to.close();
      else to.enqueue(next.value);
    },
  });
}
