// Takes the pictures out of one file, in a Worker of its own (extractor-worker.ts) which is given the
// ranges of the file it asks for and nothing else: no binding, no network (ranges.ts). A page is
// decoded when the one before was taken, so a file of a thousand pages takes the memory of a few.

import { registerImageDecoders } from "unpdf";
import { type Extract, LIMITS } from "./limits.js";
import { type PagePicture, picturesOf } from "./pdf-pictures.js";
import { pictureOf, smaller } from "./pixels.js";
import { openPdf, type RangeFile, type Send, type Told, working } from "./ranges-worker.js";

async function extract(ask: Extract, file: RangeFile, send: Send): Promise<void> {
  const give = async (page: number, pictures: PagePicture[]) => {
    for (let picture = pictures.shift(); picture; picture = pictures.shift()) {
      const { width, height, data } = smaller(picture.gray, LIMITS.recognized);
      await send({ page, width, height, place: picture.place }, data);
    }
    await send({ page, end: true });
  };
  if (ask.kind === "picture") {
    const gray = pictureOf(await file.get(0, file.size), LIMITS.pixels);
    // its own unit square
    const picture: PagePicture = { gray, place: [1, 0, 0, 1, 0, 0] };
    for (const page of ask.pages) await give(page, [picture]);
    return;
  }
  registerImageDecoders();
  const pdf = openPdf(file, {
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    maxImageSize: LIMITS.pixels,
  });
  try {
    for (const page of ask.pages)
      await give(page, await pdf.guarded(picturesOf(await pdf.fresh(), page, LIMITS)));
  } finally {
    // PDF.js keeps what it read otherwise, and a host may use this Worker again
    await pdf.close();
  }
}

/** The Worker's work (extractor-worker.ts); a file that can't be read is said, not thrown. */
export const work = (ask: Extract, size: number, get: RangeFile["get"], told: Told) =>
  working(size, get, told, async (file, send) => {
    try {
      await extract(ask, file, send);
    } catch (e) {
      await send({ failed: String(e) });
    }
  });
