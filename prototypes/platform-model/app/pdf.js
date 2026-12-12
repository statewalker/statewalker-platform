// PROTOTYPE fragment: PDF. Opens `application/pdf` resources in a PDF viewer. Two halves:
//   - here (runs in the app runtime): the "editor" view for PDFs, an A2UI surface whose main
//     component is `PdfViewer`, a component the basic catalog lacks;
//   - app/pdf.client.js (runs in the page): `PdfViewer` itself, on EmbedPDF (PDFium in
//     WebAssembly), which reads the document through the resource's `files/content` adapter.
// The page learns which client halves to load from runtime.clientModules(); a runtime without this
// fragment opens a PDF in the plain text editor (files/text-editor), like any unknown type.
//
// Source of the pattern: statewalker-platform fragments/system.a2ui (a fragment contributes a
// catalog component to the `catalog` point; `defineComponent` declares its props) and
// apps/files' editors chosen by MIME type. Simplified: the component's props are not declared or
// validated; the client half is one module the page imports.
import { column, surface, text } from "../src/a2ui.js";
import { defineFragment } from "../src/fragment.js";

export default defineFragment({
  id: "org.example.pdf",
  version: "1.0.0",
  title: "PDF",

  // The page side: a module (built by run.mjs from app/<source>) and the components it defines.
  client: { source: "pdf.client.js", components: ["PdfViewer"] },

  adapters: [
    {
      id: "pdf/viewer",
      level: "resource",
      mime: ["application/pdf"],
      view: "editor",
      create: (resource) => ({
        open: async () =>
          surface("editor", [
            column("root", ["title", "viewer"]),
            text("title", resource.path, "h3"),
            { id: "viewer", component: "PdfViewer", uri: resource.uri, name: resource.path },
          ]),
      }),
    },
  ],
});
