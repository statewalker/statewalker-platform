// Pages of a PDF as a scanner would give them: drawn by PDFium in gray at 300 dpi, each a JPEG, and
// put into a PDF that holds no text.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";
import { encode } from "jpeg-js";

const DPI = 300;
const QUALITY = 80;
/** As the text recognition takes a picture whole. */
const MAX_PIXELS = 12e6;

let pdfium: Promise<WrappedPdfiumModule> | undefined;
const opened = () => {
  pdfium ??= (async () => {
    const wasm = createRequire(import.meta.url).resolve("@embedpdf/pdfium/pdfium.wasm");
    const module = await init({ wasmBinary: new Uint8Array(readFileSync(wasm)).buffer });
    module.PDFiumExt_Init();
    return module;
  })();
  return pdfium;
};

interface Picture {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** The page's size, in points. */
  size: [width: number, height: number];
}

/** The pages `numbers` (from 1) of `pdf` as a PDF of pictures; undefined when PDFium can't draw them. */
export async function scanned(pdf: Uint8Array, numbers: number[]): Promise<Uint8Array | undefined> {
  const m = await opened();
  const { malloc, free } = m.pdfium.wasmExports;
  // its memory, anew each time: it moves as it grows. The package's types leave it out
  const heap = () => (m.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8;
  const at = malloc(pdf.length);
  heap().set(pdf, at);
  const doc = m.FPDF_LoadMemDocument(at, pdf.length, "");
  try {
    if (!doc) return undefined;
    const pictures: Picture[] = [];
    for (const n of numbers) {
      const page = m.FPDF_LoadPage(doc, n - 1);
      if (!page) return undefined;
      const size: [number, number] = [m.FPDF_GetPageWidthF(page), m.FPDF_GetPageHeightF(page)];
      const scale = Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (size[0] * size[1])));
      const width = Math.max(1, Math.floor(size[0] * scale));
      const height = Math.max(1, Math.floor(size[1] * scale));
      const pixels = malloc(width * height * 4);
      const bitmap = m.FPDFBitmap_CreateEx(width, height, 4, pixels, width * 4);
      m.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
      // with its annotations, in gray
      m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0x01 | 0x08);
      const data = heap().slice(pixels, pixels + width * height * 4);
      m.FPDFBitmap_Destroy(bitmap);
      free(pixels);
      m.FPDF_ClosePage(page);
      pictures.push({ jpeg: encode({ data, width, height }, QUALITY).data, width, height, size });
    }
    return bound(pictures);
  } finally {
    if (doc) m.FPDF_CloseDocument(doc);
    free(at);
  }
}

/** A PDF of one picture a page. */
function bound(pictures: Picture[]): Uint8Array {
  const parts: Buffer[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part);
    parts.push(bytes);
    length += bytes.length;
  };
  const offsets: number[] = [];
  const object = (body: string, stream?: Uint8Array) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n${body}\n`);
    if (stream) {
      add("stream\n");
      add(stream);
      add("\nendstream\n");
    }
    add("endobj\n");
  };
  add("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pictures.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  object(`<< /Type /Pages /Kids [${kids}] /Count ${pictures.length} >>`);
  pictures.forEach(({ jpeg, width, height, size: [w, h] }, i) => {
    const n = 3 + i * 3;
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`,
    );
    const draw = Buffer.from(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`);
    object(`<< /Length ${draw.length} >>`, draw);
    object(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
      jpeg,
    );
  });
  const xref = length;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const at of offsets) add(`${String(at).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}
