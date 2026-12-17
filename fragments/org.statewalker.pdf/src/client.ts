// The PDF fragment's client half, loaded by the page (web/app.ts) when the runtime has the
// fragment. It defines `PdfViewer`: the document's bytes come from the runtime (the resource's
// bytes, by the runtime's content route), and EmbedPDF draws them, with its own toolbar,
// thumbnails, search and zoom.
//
// EmbedPDF (@embedpdf/snippet, MIT, https://www.embedpdf.com) is served as published, from
// build/vendor/embedpdf (scripts/build.ts copies it there), with its PDFium wasm next to it:
// nothing comes from a CDN. It is imported on the first PDF opened, so other pages never load
// its ~7 MB.

import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { PDF_VIEWER, type PdfViewerProps } from "./api.js";

const vendor = new URL("./vendor/embedpdf/", new URL("..", import.meta.url)); // build/vendor/…

interface EmbedPdf {
  init(options: object): unknown;
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    PDF_VIEWER,
    ({ uri, name }: PdfViewerProps, { content }) => {
      const target = document.createElement("div");
      target.className = "pdf-viewer";
      target.style.height = "calc(100vh - 8rem)";
      (async () => {
        const [{ default: EmbedPDF }, bytes] = (await Promise.all([
          import(/* @vite-ignore */ new URL("embedpdf.js", vendor).href),
          content.read(uri),
        ])) as [{ default: EmbedPdf }, Uint8Array | undefined];
        if (!bytes?.length) {
          target.textContent = `${uri} is empty`;
          return;
        }
        const buffer = bytes.slice().buffer;
        EmbedPDF.init({
          type: "container",
          target,
          wasmUrl: new URL("pdfium.wasm", vendor).href,
          documentManager: { initialDocuments: [{ buffer, name }] },
        });
      })().catch((e) => {
        target.textContent = `PDF viewer failed: ${e.message ?? e}`;
      });
      return target;
    },
    ["uri", "name"],
  );
}
