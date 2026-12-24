// PROTOTYPE fragment: PDF. Opens `application/pdf` resources in a PDF viewer, and reads them as
// documents (document.ts, in the app runtime). The viewer has two halves:
//   - views.ts (runs in the app runtime): the "editor" view, a surface with a `PdfViewer`;
//   - client.ts (runs in the page): `PdfViewer` itself, on EmbedPDF.
// The page learns which client halves to load from runtime.clientModules(); a runtime without this
// fragment opens a PDF in the plain text editor, like any unknown type.
//
// Source of the pattern: statewalker-platform fragments/system.a2ui (a fragment contributes a
// catalog component to the `catalog` point) and apps/files' editors chosen by MIME type.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { readBytes } from "@statewalker/system.files/content";
import { ID as PDF, PDF_VIEWER } from "./api.js";
import { LIMITS, pdfDocument } from "./document.js";
import { views } from "./views.js";

export default defineFragment({
  id: PDF,
  title: "PDF",
  requires: [FileContent],
  client: { source: "client.ts", components: [PDF_VIEWER] },
  contributes: [
    ...views(),
    provide(MarkdownAdapter, {
      level: "resource",
      mime: ["application/pdf"],
      extensions: [".pdf"],
      create: (resource) => ({
        async document() {
          const bytes = await readBytes(resource.require(FileContent), LIMITS.size);
          return bytes && pdfDocument(bytes);
        },
      }),
    }),
  ],
});
