// PDF files. Opens `application/pdf` resources in a viewer, and reads them as documents
// (document.ts, in the app runtime, from what server.ts reads in a Worker of its own). The viewer
// has two halves:
//   - views.ts (runs in the app runtime): the "editor" view, a surface with a `PdfViewer`;
//   - client/ (runs in the page): `PdfViewer` itself, on EmbedPDF.
// The page learns which client halves to load from runtime.clientModules(); a runtime without this
// fragment opens a PDF in the plain text editor, like any unknown type.
//
// Source of the pattern: statewalker-platform fragments/system.a2ui (a fragment contributes a
// catalog component to the `catalog` point) and apps/files' editors chosen by MIME type.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { readBytes, Unreadable } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { TextRecognition } from "@statewalker/fragment.ocr/api";
import { ID, PDF_VIEWER, PdfReader, type PdfReaderApi } from "./api.js";
import { pdfDocument } from "./document.js";
import { fileInfo } from "./file-info.js";
import { pdfHelp } from "./help.js";
import { LIMITS } from "./pages.js";
import type { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "PDF",
  requires: [FileContent, L10n],
  bindings: { loader: true },
  client: { source: "../client/client.tsx", components: [PDF_VIEWER] },
  contributes: [
    ...views(),
    ...fileInfo(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => pdfHelp }) }),
    // its server part, as the runtime: the file's bytes come from the resource
    adapter<PdfReaderApi, typeof server>(PdfReader, (f) => {
      const runtime = f.asRuntime();
      return { read: (bytes, limits) => runtime.server.read(bytes, limits) };
    }),
    provide(MarkdownAdapter, {
      level: "resource",
      mime: ["application/pdf"],
      extensions: [".pdf"],
      // raised when a PDF is read otherwise: what was kept of each is then read again
      facts: { version: 3 },
      create: (resource) => ({
        async document() {
          const bytes = await readBytes(resource.require(FileContent), LIMITS.size);
          if (!bytes) return undefined;
          const text = await resource.mount.workspace.requireFor(PdfReader, undefined).read(bytes);
          if ("reason" in text) throw new Unreadable(text.reason);
          // scanned pages are pictures: their text is recognized where the application can
          const pages = text.pages.flatMap((page, i) => (page.length ? [] : [i + 1]));
          const found = pages.length
            ? await resource.mount.workspace
                .getFor(TextRecognition, undefined)
                ?.read({ uri: resource.uri, bytes, kind: "pdf", pages })
            : undefined;
          for (const [page, paragraphs] of found?.pages ?? [])
            text.pages[page - 1] = paragraphs.map((text) => ({ text, size: 0, recognized: true }));
          // none yet, or none at all: said, or the PDF would pass for one that was read
          if (!text.pages.some((page) => page.length))
            throw new Unreadable(found?.pending ? "recognizing" : "no-text");
          return pdfDocument(text);
        },
      }),
    }),
  ],
});
