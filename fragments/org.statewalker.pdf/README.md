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
| `org.statewalker.pdf/reader` | workspace | any |  |
| `system.files/markdown` | resource | application/pdf, ..pdf |  |

**Halves**

- Server part (its fragment instance): `read`.
- Client half (`client.ts`): the components `PdfViewer`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/content` (adapter)
<!-- provides:end -->

- The viewer is the `Editor` of `application/pdf` (`.pdf`) files: system.files' `OpenResource` opens it, titled by the file's path, with a `PdfViewer` component given the document's `uri` and `name`. A user who may not read the file opens nothing.
- The client half (`src/client.ts`) defines `PdfViewer`: it reads the document's bytes through the runtime's content route and draws them with EmbedPDF. EmbedPDF (about 7 MB) is imported on the first PDF opened, from `build/vendor/embedpdf`, with its PDFium wasm next to it.
- **The content of a PDF** is given by a `MarkdownAdapter` (system.files): `read-document` answers with it. Each page that has text is a section (`page-3`, with its page as its place), titled by the PDF's outline, else by its first heading, else by its number. A PDF only says where each piece of text stands and how large it is: paragraphs, headings and lists are put back from that, tables come as lines, and pictures and scanned pages give nothing. Text in a font that relies on one of Adobe's own character maps (some older Chinese, Japanese and Korean files) may be missing.
- **A PDF is not trusted, and is read in a Worker of its own.** PDF.js (`unpdf`) can't be interrupted, and a small file can keep it busy without end. The server part (`src/server.ts`) gives the PDF to a Worker that the host's Worker Loader loads (`src/worker.ts`, bundled by `scripts/build-reader.mjs`), with no binding and no network, and ends it with its answer or after 12 seconds. One PDF is read at a time in a process; the others wait up to 30 seconds, two for each application runtime and eight in all, and more are told that it is `busy`.
  - On CellB (Node, Bun, a browser) the Worker is a thread that is ended at once: the host answers others meanwhile. A crafted PDF can still take up to about 2 GB of memory for these seconds.
  - Cloudflare stops it by its processor time (`limits.cpuMs`). This is not tested here.
  - `workerd` run by yourself ends no loaded Worker and enforces no such limit: one Worker reads all PDFs, and a crafted PDF blocks the server. Give it no `LOADER` when its projects have writers you don't trust.
  - A host without a Worker Loader (the in-process host of tests) reads no PDF and says so (`not-on-this-host`).
- Reading stops at 30 MB, 5,000 pages, 50,000 paragraphs, 2 million characters or 10 seconds, and says the PDF is too large; one with a password says it is protected. PDF.js does not limit what a stream of a small file unpacks to: `patches/unpdf.patch` does, at 32 MB. A new version of `unpdf` needs the patch again, and a test fails without it.
- No commands or settings. A runtime without this fragment opens a PDF in the plain text editor, like any unknown type.

## Requires

- `@statewalker/system.files` (`FileContent`; `MarkdownAdapter` and its library `/content`), `unpdf`, and `@statewalker/core.sdk` (with `./a2ui`).
- To read PDFs, a Worker Loader bound as `LOADER` (`worker_loaders` in the application's `wrangler.jsonc`), and the fragment's server part (`withServer(pdf, server)`). On Cloudflare this is Dynamic Workers. The viewer needs neither.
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
import { server as pdfServer } from "@statewalker/fragment.pdf/server";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(pdf, pdfServer),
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
