// PROTOTYPE fragment: PDF. Opens `application/pdf` resources in a PDF viewer. Two halves:
//   - views.ts (runs in the app runtime): the "editor" view, a surface with a `PdfViewer`;
//   - client.ts (runs in the page): `PdfViewer` itself, on EmbedPDF.
// The page learns which client halves to load from runtime.clientModules(); a runtime without this
// fragment opens a PDF in the plain text editor, like any unknown type.
//
// Source of the pattern: statewalker-platform fragments/system.a2ui (a fragment contributes a
// catalog component to the `catalog` point) and apps/files' editors chosen by MIME type.

import { defineFragment } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { ID as PDF, PDF_VIEWER } from "./api.js";
import { views } from "./views.js";

export default defineFragment({
  id: PDF,
  version: "1.0.0",
  title: "PDF",
  requires: [FileContent],
  client: { source: "client.ts", components: [PDF_VIEWER] },
  contributes: () => views(),
});
