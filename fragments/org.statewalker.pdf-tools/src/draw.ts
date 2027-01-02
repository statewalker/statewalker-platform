// Pages drawn as pictures, by PDFium (WebAssembly), which the viewer draws them with too.

import { encode } from "fast-png";
import { type Picture, Refused } from "./job.js";
import type { Jpeg } from "./jpeg.js";
import { type Limits, PIXELS } from "./limits.js";
import { pagesIn } from "./page-list.js";
import { opened } from "./pdfium.js";
import type { Made } from "./work.js";

/** PDFium's own numbers: to draw notes too, and red first. */
const DRAW = 0x01 | 0x10;
const WHITE = 0xffffffff;
const QUALITY = 88;

/** Draws pages of a PDF, each given to `take` as it is made. Answers how many pages it has. */
export async function draw(
  bytes: Uint8Array,
  { pages = "1-", dots, format }: { pages?: string; dots: number; format: Picture },
  limits: Limits,
  module: WebAssembly.Module,
  jpeg: () => Promise<Jpeg>,
  take: (made: Made) => Promise<void>,
): Promise<number> {
  const { its, document, pages: count, bytesAt } = await opened(bytes, module);
  const list = pagesIn(pages, count, limits.pages);
  if (list.length > limits.parts) throw new Refused("too-large");
  // the fields of a form are drawn apart, by what would have a person fill them
  const form = its.PDFiumExt_InitFormFillEnvironment(document, its.PDFiumExt_OpenFormFillInfo());
  let all = 0;
  for (const [part, number] of list.entries()) {
    const page = its.FPDF_LoadPage(document, number - 1);
    if (!page) throw new Refused("damaged");
    const [w, h] = [its.FPDF_GetPageWidthF(page), its.FPDF_GetPageHeightF(page)];
    // a poster gets fewer dots
    const scale = Math.min(dots / 72, Math.sqrt(PIXELS / Math.max(1, w * h)));
    const [width, height] = [
      Math.max(1, Math.round(w * scale)),
      Math.max(1, Math.round(h * scale)),
    ];
    const bitmap = its.FPDFBitmap_Create(width, height, 0);
    if (!bitmap) throw new Refused("too-large");
    its.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, WHITE);
    its.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, DRAW);
    if (form) its.FPDF_FFLDraw(form, bitmap, page, 0, 0, width, height, 0, DRAW);
    const from = its.FPDFBitmap_GetBuffer(bitmap);
    const drawn = bytesAt(from, width * height * 4);
    its.FPDFBitmap_Destroy(bitmap);
    its.FPDF_ClosePage(page);
    const made =
      format === "jpeg"
        ? (await jpeg()).encode({ width, height, data: drawn }, QUALITY)
        : encode({ width, height, data: opaque(drawn), channels: 3 });
    if (!made) throw new Refused("too-large");
    all += made.length;
    if (all > limits.made) throw new Refused("too-large");
    await take({ part, pages: String(number), count: 1, bytes: made });
  }
  return count;
}

/** Three bytes a pixel, in place. */
function opaque(data: Uint8Array): Uint8Array {
  let to = 0;
  for (let from = 0; from < data.length; from += 4) {
    data[to++] = data[from] as number;
    data[to++] = data[from + 1] as number;
    data[to++] = data[from + 2] as number;
  }
  return data.subarray(0, to);
}
