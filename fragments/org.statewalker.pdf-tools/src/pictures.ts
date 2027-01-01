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
    const jpeg = jpegInfo(bytes);
    const png = jpeg ? undefined : pngSize(bytes);
    const size = jpeg ?? png;
    if (!size?.width || !size.height) throw new Refused("bad-picture");
    // a PNG is unpacked to go in
    if (png && png.width * png.height > PIXELS) throw new Refused("too-large");
    const picture = await (jpeg ? document.embedJpg(bytes) : document.embedPng(bytes)).catch(() => {
      throw new Refused("bad-picture");
    });
    const turn = jpeg?.turn ?? 1;
    const [width, height] = turn > 4 ? [size.height, size.width] : [size.width, size.height];
    const own = Math.min(72 / DOTS, LONGEST / Math.max(width, height));
    const upright = paper === "picture" ? [width * own, height * own] : PAPERS[paper];
    const [w = 0, h = 0] = paper !== "picture" && width > height ? [...upright].reverse() : upright;
    const page = document.addPage([w, h]);
    const scale = Math.min(w / width, h / height);
    const [wide, tall] = [width * scale, height * scale];
    const [a, b, c, d, e, f] = LAID[turn] as (typeof LAID)[number];
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(wide, 0, 0, tall, (w - wide) / 2, (h - tall) / 2),
      concatTransformationMatrix(a, b, c, d, e, f),
      drawObject(page.node.newXObject("Picture", picture.ref)),
      popGraphicsState(),
    );
    // written now, so that the file it came of can go
    await picture.embed();
  }
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || at.getUint32(0) !== 0x89504e47 || at.getUint32(4) !== 0x0d0a1a0a)
    return undefined;
  return { width: at.getUint32(16), height: at.getUint32(20) };
}
