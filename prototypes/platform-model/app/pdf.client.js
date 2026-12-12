// PROTOTYPE: the PDF fragment's client half, loaded by the page (web/app.js) when the runtime has
// the fragment. It defines the A2UI component `PdfViewer` ({ uri, name }): the document's bytes
// come from the runtime (`files/content` of the resource, as base64), and EmbedPDF draws them, with
// its own toolbar, thumbnails, search and zoom.
//
// EmbedPDF (@embedpdf/snippet, MIT, https://www.embedpdf.com) is served as published, from
// build/vendor/embedpdf (run.mjs copies it there), with its PDFium wasm next to it: nothing comes
// from a CDN. It is imported on the first PDF opened, so other pages never load its ~7 MB.

const vendor = new URL("./vendor/embedpdf/", new URL("..", import.meta.url)); // build/vendor/…

/** @param {{ define: (name: string, render: Function) => void }} renderer */
export function activate(renderer) {
  renderer.define("PdfViewer", ({ uri, name }, { runtime }) => {
    const target = document.createElement("div");
    target.className = "pdf-viewer";
    target.style.height = "calc(100vh - 8rem)";
    (async () => {
      const [{ default: EmbedPDF }, base64] = await Promise.all([
        import(/* webpackIgnore: true */ new URL("embedpdf.js", vendor).href),
        runtime("call", uri, "files/content", "base64"),
      ]);
      if (!base64) {
        target.textContent = `${uri} is empty`;
        return;
      }
      const buffer = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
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
  });
}
