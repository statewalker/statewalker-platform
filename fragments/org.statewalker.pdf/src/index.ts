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

import { adapter, defineFragment, provide, type Resource } from "@statewalker/core.sdk";
import { TextRecognition } from "@statewalker/fragment.ocr/api";
import { answerRange, lending } from "@statewalker/fragment.ocr/ranges";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { Unreadable } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  ID,
  PDF_VIEWER,
  PdfReader,
  type PdfReaderApi,
  type PdfText,
  PdfTexts,
  type PdfTextsApi,
} from "./api.js";
import { pdfDocument } from "./document.js";
import { fileInfo } from "./file-info.js";
import { pdfHelp } from "./help.js";
import type { server } from "./server.js";
import { views } from "./views.js";

async function textOf(resource: Resource): Promise<PdfText | undefined> {
  const content = resource.require(FileContent);
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  const reader = resource.mount.workspace.requireFor(PdfReader, undefined);
  return lending(content, stats.size, (file) => reader.read(file));
}

export default defineFragment({
  id: ID,
  title: "PDF",
  requires: [FileContent, L10n],
  bindings: { loader: "own" },
  // its server part reads the files by ranges
  answer: answerRange,
  client: { source: "../client/client.tsx", components: [PDF_VIEWER] },
  contributes: [
    ...views(),
    ...fileInfo(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => pdfHelp }) }),
    // its server part, as the runtime: it asks for ranges of the file
    adapter<PdfReaderApi, typeof server>(PdfReader, (f) => {
      const runtime = f.asRuntime();
      return { read: (file, limits) => runtime.server.read(file, limits) };
    }),
    // it lends the file itself: a fragment installed as an archive has another copy of `lending`
    adapter<PdfTextsApi>(PdfTexts, (f) => ({ read: (uri) => textOf(f.workspace.resource(uri)) })),
    provide(MarkdownAdapter, {
      level: "resource",
      mime: ["application/pdf"],
      extensions: [".pdf"],
      // raised when a PDF is read otherwise: what was kept of each is then read again
      facts: { version: 5 },
      create: (resource) => ({
        async document() {
          const text = await textOf(resource);
          if (!text) return undefined;
          if ("reason" in text) throw new Unreadable(text.reason);
          // scanned pages are pictures: their text is recognized where the application can
          // a scanned form has answers, and no text of its own
          const pages = text.pages.flatMap((page, i) =>
            page.every(({ recognized }) => recognized) ? [i + 1] : [],
          );
          const found = pages.length
            ? await resource.mount.workspace
                .getFor(TextRecognition, undefined)
                ?.read({ uri: resource.uri, kind: "pdf", pages })
            : undefined;
          for (const [page, paragraphs] of found?.pages ?? [])
            text.pages[page - 1] = [
              ...paragraphs.map((text) => ({ text, size: 0, recognized: true as const })),
              ...(text.pages[page - 1] ?? []),
            ];
          // none yet, or none at all: said, or the PDF would pass for one that was read
          if (!text.pages.some((page) => page.length))
            throw new Unreadable(found?.pending ? "recognizing" : "no-text");
          return pdfDocument(text);
        },
      }),
    }),
  ],
});
