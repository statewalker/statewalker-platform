# @statewalker/fragment.pdf

Opens PDF files in a viewer in the page, with EmbedPDF's toolbar, thumbnails, search and zoom. For the viewer, the runtime only says which document to show; the page reads its bytes and draws it, and nothing is loaded from a CDN. The runtime also reads a PDF's text as a document, for the assistant and the other fragments.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.pdf/viewer`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.pdf/viewer` | resource | application/pdf, ..pdf | `editor` |
| `system.files/markdown` | resource | application/pdf, ..pdf |  |

**Halves**

- Client half (`client.ts`): the components `PdfViewer`.

**Requires**

`system.files/content` (adapter)
<!-- provides:end -->

- The viewer is the `Editor` of `application/pdf` (`.pdf`) files: system.files' `OpenResource` opens it, titled by the file's path, with a `PdfViewer` component given the document's `uri` and `name`. A user who may not read the file opens nothing.
- The client half (`src/client.ts`) defines `PdfViewer`: it reads the document's bytes through the runtime's content route and draws them with EmbedPDF. EmbedPDF (about 7 MB) is imported on the first PDF opened, from `build/vendor/embedpdf`, with its PDFium wasm next to it.
- **The content of a PDF** (`src/document.ts`) is given by a `MarkdownAdapter` (system.files), on every host: `read-document` answers with it. Each page that has text is a section (`page-3`, with its page as its place), titled by the PDF's outline, else by its first heading, else by its number. A PDF only says where each piece of text stands and how large it is: paragraphs, headings and lists are put back from that, tables come as lines, and pictures and scanned pages give nothing. Text in a font that relies on one of Adobe's own character maps (some older Chinese, Japanese and Korean files) may be missing.
- A PDF is not trusted: reading one stops at 100 MB, 5,000 pages, 2 million characters or 20 seconds, and says it is too large; one with a password says it is protected. PDF.js, which reads it (`unpdf`, about 440 KB compressed, loaded with the first PDF read), does not limit what a stream of a small file unpacks to: `patches/unpdf.patch` does, at 32 MB. A new version of `unpdf` needs the patch again, and a test fails without it.
- No commands, settings or server part. A runtime without this fragment opens a PDF in the plain text editor, like any unknown type.

## Requires

- `@statewalker/system.files` (`FileContent`; `MarkdownAdapter` and its library `/content`), `unpdf`, and `@statewalker/core.sdk` (with `./a2ui`).
- The application's page build copies `@embedpdf/snippet` and its PDFium wasm to `build/vendor/embedpdf`, through the `vendor` option of `@statewalker/devkit.app.node`'s build (as `apps/notes/scripts/build.ts` does).

## Use

```ts
import { Subscriber } from "@statewalker/core.host/testing";
import { withServer } from "@statewalker/core.sdk";
import { testApplication } from "@statewalker/core.host.node/testing";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import pdf from "@statewalker/fragment.pdf";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  pdf,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/docs/report.pdf", base64 }); // a PDF's bytes
const tab = new Subscriber("tab", await app.connect());
const { surfaceId } = await app.run(OpenResource, { uri: "resource://notes/docs/report.pdf" });
await tab.until(() => tab.model(surfaceId)?.title); // "docs/report.pdf"
tab.components(surfaceId); // […, { component: "PdfViewer", uri: "resource://notes/docs/report.pdf", name: "docs/report.pdf" }]
```

An application includes it by listing `org.statewalker.pdf` in its `Application.fragments`, as the notes, files and chat applications do, and vendors EmbedPDF in its build.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its client half and assets are in the package.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a PDF opens in its viewer, titled by its path, its surface holding a `PdfViewer` for the document's URI; a stranger opens no PDF. The document itself is drawn in the page.
- `tests/document.test.ts`: a PDF as a document: its pages, paragraphs, headings and lists, the same for the same bytes; a locked one, one beyond the limits, one whose stream unpacks to 300 MB; `read-document` on a PDF.
- It is installed with the other fragments in `apps/notes/tests/lifecycle.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files).
- Used by: [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes).
<!-- layer:end -->
