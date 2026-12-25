// PDFium in a worker of its own, as EmbedPDF (https://www.embedpdf.com, MIT) runs it. Each opened
// file has its own: one that keeps PDFium busy without end stops with its viewer, and the others
// go on. Its WebAssembly is served with the page (build/vendor/embedpdf, which the application's
// scripts/build.ts copies): nothing comes from a CDN.

import { createPdfiumEngine } from "@embedpdf/engines/pdfium-worker-engine";
import type { PdfEngine } from "@embedpdf/models";

export type Engine = PdfEngine<Blob>;

// this module is in build/chunks/ or build/fragments/
const WASM = new URL("../vendor/embedpdf/pdfium.wasm", import.meta.url).href;

export const newEngine = (): Engine =>
  createPdfiumEngine(WASM, {
    encoderPoolSize: 1,
    // without this the engine asks a CDN for the fonts a PDF names and does not hold
    fontFallback: { fonts: {} },
  });
