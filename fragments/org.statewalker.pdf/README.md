# @statewalker/fragment.pdf

Opens PDF files in a viewer in the page: thumbnails, bookmarks, find, zoom, rotation, text to select and copy, and links. For the viewer, the runtime only says which document to show; the page reads its bytes and draws it, and nothing is loaded from a CDN. The runtime also reads a PDF's text as a document, for the assistant and the other fragments.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.pdf/viewer`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.pdf/viewer` | resource | application/pdf, ..pdf | `editor` |
| `system.files/file-preview` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.pdf/reader` | workspace | any |  |
| `org.statewalker.pdf/texts` | workspace | any |  |
| `system.files/markdown` | resource | application/pdf, ..pdf |  |

**Halves**

- Server part (its fragment instance): `read`.
- Client half (`../client/client.tsx`): the components `PdfViewer`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- The viewer is the `Editor` of `application/pdf` (`.pdf`) files: system.files' `OpenResource` opens it, titled by the file's path, with a `PdfViewer` component. The view's data names the file by its `uri`, with a `rev` that changes when the file does, and its texts in `labels` (de, fr, ru in `org.statewalker.pdf.l10n`). A changed file is read again, at the same page and zoom. A user who may not read the file opens nothing.
- The client half (`client/`) defines `PdfViewer`, on [EmbedPDF](https://www.embedpdf.com)'s plugins, put together as in [Extend UI](https://www.extend.ai/ui)'s viewer. Its controls are in the page's toolbox and in the View menu, with the frame that `org.statewalker.office`'s viewers have; Find (`Ctrl+F`) and Copy Text (`Ctrl+C`) are in the Edit menu while the PDF is the active document; its bookmarks are the Outline, which marks the one being read and shows the pages under them as thumbnails. A thumbnail is drawn when it comes in sight, and the last 300 are kept while the file is open. It is loaded with the first PDF opened, PDFium's wasm (about 5 MB) from `build/vendor/embedpdf`.
- **What a search found** is marked on the page it opens, over the words, until the reader moves on ([what each kind of file marks](../../docs/reference/found-text.md)). A scanned page has no words to mark.
- **Drawing on the pages.** Another fragment may provide `PageTools` on the workspace (`@statewalker/fragment.pdf/api`): the viewer then has a button for each tool, to draw boxes or lines by hand on the pages, and gives them to the command of that fragment that the person chooses, in points from the upper left corner of each page as it is shown. `org.statewalker.pdf-tools` blacks boxes out, puts a picture of a signature in one, and makes the lines a signature.
- **A PDF is not trusted in the page either.** Each opened file has a PDFium of its own, in a worker that ends when the viewer closes: one that never finishes a page leaves the page and the other PDFs working. A file that does not open in 30 seconds, larger than 500 MB or with more than 20,000 pages is not shown. Links lead to places in the document, or to `http`, `https` and `mailto` addresses, in a new tab; any other kind is left out.
- The explorer shows a PDF of up to 20 MB by its first page (`FilePreview`, `client/first-page.ts`), in File Properties and as a thumbnail in a file panel; one that is damaged, protected or takes too long keeps its icon.
- Text whose font the PDF does not hold is drawn in PDFium's own fonts, which have Latin letters only: other scripts stay blank there. The viewer doesn't annotate or print.
- **The content of a PDF** is given by a `MarkdownAdapter` (system.files): `read-document` answers with it. Each page that has text is a section (`page-3`, with its page as its place), titled by the PDF's outline, else by its first heading, else by its number. A PDF only says where each piece of text stands and how large it is: paragraphs, headings and lists are put back from that, and tables come as lines. The text of scanned pages is recognized by `org.statewalker.ocr`, where the application has it: until it is known, a PDF of scanned pages only is refused as `recognizing`, and any other is read without them. Where nothing recognizes it, a PDF with no text on any page is refused as `no-text`. Text in a font that relies on one of Adobe's own character maps (some older Chinese, Japanese and Korean files) may be missing.
- **A PDF is not trusted, and is read in a Worker of its own.** PDF.js (`unpdf`) can't be interrupted, and a small file can keep it busy without end. The server part (`src/server.ts`) has it read by a Worker that the host's Worker Loader loads (`src/worker.ts`, bundled by `scripts/build-reader.mjs`), with no binding and no network, and ends it when it refused the PDF or after 12 seconds, and a tenth of a second more for each MB, up to a minute. The time that the file's storage takes is not counted, up to a minute more; then the read fails, to be tried again, and the PDF is not said to be too large. One PDF is read at a time in a process; the others wait up to 30 seconds, two for each application runtime and eight in all, and more are told that it is `busy`.
  - On CellB (Node, Bun, a browser) the Worker is a thread that is ended at once: the host answers others meanwhile. One that read a PDF well reads the next of the same application runtime, since its start takes longer than most PDFs do, and is ended after 3 seconds without one, 50 files or 64 MB (`src/kept.ts`). A crafted PDF can still take memory for these seconds: on Node up to about 1 GB, twice the memory limit that the platform's applications set for a loaded Worker (`limits.memory_mb`), and up to about 2 GB on Bun or in a browser, which apply no limit.
  - Cloudflare stops it by its processor time (`limits.cpuMs`). This is not tested here.
  - `workerd` run by yourself ends no loaded Worker that keeps busy, only one that uses too much memory: one Worker reads all PDFs, and a crafted PDF blocks the server. Give it no `LOADER` when its projects have writers you don't trust.
  - A host without a Worker Loader (the in-process host of tests) reads no PDF and says so (`not-on-this-host`).
- **A PDF is read by ranges.** The Worker asks for the pieces it needs (all at once for a PDF of up to 8 MB), and the runtime half reads just those from the file's storage (`ranges.ts` of `org.statewalker.ocr`). Pictures are left where they are. The text of a scan of 500 MB with 420 pages takes 14 MB of it, and about a second.
- Reading stops at 2 GB, 5,000 pages, 50,000 paragraphs, 2 million characters or its time, and says the PDF is too large; one with a password says it is protected. PDF.js does not limit what a stream of a small file unpacks to, takes memory for the whole file, and loads pictures: `patches/unpdf.patch` limits the first to 32 MB and changes the others. A new version of `unpdf` needs the patch again, and tests fail without it.
- Its help page, "PDF files", is among the files' pages.
- No commands or settings. A runtime without this fragment opens a PDF in the plain text editor, like any unknown type.

## Requires

- `@statewalker/system.files` (`FileContent`; `MarkdownAdapter` and its library `/content`), `@statewalker/system.l10n`, `@statewalker/system.workbench` (`HelpSource`), `@statewalker/fragment.ocr` (`TextRecognition`, used where the application has the fragment; its library `/ranges`), `unpdf`, and `@statewalker/core.sdk` (with `./a2ui`). The client half draws with `@statewalker/core.ui.view-shadcn` and `@statewalker/fragment.office/frame` in `@statewalker/core.shell.browser`'s tree, React being the page's.
- To read PDFs, a Worker Loader bound as `LOADER` (`worker_loaders` in the application's `wrangler.jsonc`), and the fragment's server part (`withServer(pdf, server)`). On Cloudflare this is Dynamic Workers. The viewer needs neither.
- The application's page build copies the `pdfium.wasm` of `@embedpdf/pdfium` to `build/vendor/embedpdf`, through the `vendor` option of `@statewalker/devkit.app.node`'s build (as `apps/notes/scripts/build.ts` does).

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
tab.components(surfaceId); // […, { component: "PdfViewer" }]
tab.model(surfaceId).uri; // "resource://notes/docs/report.pdf"
```

An application includes it by listing `org.statewalker.pdf` in its `Application.fragments`, as the notes, files and chat applications do, vendors PDFium in its build, and names the fragment's `client` folder in its style sheet (`@source`).

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its client half and assets are in the package.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a PDF opens in its viewer, titled by its path, its surface holding a `PdfViewer` and its data the document's URI and a revision that follows the file; a stranger opens no PDF; areas marked go to the command that takes them. `tests/marks.test.ts`: where a box is on a page with a turn of its own.
- `tests/client.test.tsx` (jsdom): the client half registers its component; a file that cannot be read says so. `tests/targets.test.ts`: where bookmarks and links may lead, and a thumbnail's size. The page checks of `apps/files` open a real PDF and find a word in it.
- `tests/document.test.ts`: a PDF as a document: its pages, paragraphs, headings and lists, the same for the same bytes; a locked one, one beyond the limits, one whose stream unpacks to 300 MB; a large one, of which only the text is read; `read-document` on a PDF.
- `tests/hosts/` (`node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare`, in the CI matrix), with `org.statewalker.ocr`, the build and the search: a PDF with a typed and a scanned page, and a picture, are found by their text on each host, and one that waits when the host restarts is read after it; a PDF of 60 MB is read by ranges.
- `tests/set/`: 1,277 PDFs, the test files of pdf.js, pypdf, pikepdf and tabula-py, downloaded and checked by `prepare.ts` and never kept in git, and 92 scanned copies made of those with the most text, whose text is known.
  - `node tests/set/run.ts workerd|cellb|bun|browser|cloudflare --subset` (in the CI matrix): 14 files stored, extracted, recognized, put into the three indexes and searched; others added, changed, renamed and removed, also after a restart, and indexed with nobody asking; what each host answers is the same (`subset.json`).
  - `node tests/set/run.ts cellb|workerd [--small]`: measures each step (storing, extracting, recognizing, each index) and each kind of search by itself: time, processor time, memory, the size of the data and of the indexes, and how many queries find their file. It writes `reports/` (`report.ts` makes tables of them), takes an hour or more for the whole set, and some minutes with `--small`, 141 of the PDFs.
- It is installed with the other fragments in `apps/notes/tests/lifecycle.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.office`](../org.statewalker.office), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
