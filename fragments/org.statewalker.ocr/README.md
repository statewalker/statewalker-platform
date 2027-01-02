# @statewalker/fragment.ocr

Recognizes the text of scanned PDF pages and of pictures (PNG and JPEG), so that the search, the wikis and the assistant find them like any other document. It runs [Tesseract](https://github.com/tesseract-ocr/tesseract), compiled to WebAssembly, on the application's own host: no picture leaves it, and nothing is downloaded while it runs.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.ocr/recognizer` | workspace | any |  |
| `org.statewalker.ocr/recognition` | workspace | any |  |
| `system.files/markdown` | resource | image/png, image/jpeg, ..png, ..jpg, ..jpeg |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.ocr/recognize` | `true` | Recognize text in pictures and scans (boolean, group `search`) |

**Halves**

- Server part (its fragment instance): `languages`, `find`, `prepare`, `places`, `start`, `waits`, `turn`, `read`, `recognize`, `told`, `later`, `forget`.
- Host bindings (its server part's context): `ctx.loader`, `ctx.shipped`, `ctx.workflows`.

**Requires**

`system.files/content` (adapter), `runtime/jobs` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- **A picture is a document.** A `MarkdownAdapter` (system.files) for `image/png` and `image/jpeg` gives the text in it as one section, `picture`. `read-document`, the search and the wikis read it as they read Markdown. A picture without text is refused as `not-text`, as before.
- **Scanned pages.** `TextRecognition` (`./api`) gives the text of a file's pictures, and `org.statewalker.pdf` asks it for the pages of a PDF that hold no text of their own. A PDF of typed and scanned pages reads as one document.
- **Where each word stands.** `TextRecognition.prepare` has a file's text recognized with the places of its lines and words, and `places` gives them, in the units of the PDF's page: `org.statewalker.pdf-tools` lays the text over a scan with them. Who asks for it gets it also where the setting is off.
- **It works in the background.** A page takes seconds, so nobody waits for it: what is not known yet is refused as `recognizing`, and a job, "Recognize the text of scanned pages and pictures", reads it. When a file is done, the chain of `org.statewalker.build` reads it again, and the search finds it. The job goes on after a restart of the host.
- **The text is kept by the file's content**, in the server part's SQL storage: a copy or a moved file is known at once, and a file that changed is read anew.
- **Languages** are those the application ships. With more than one, the first page with text is read in each, and the one that Tesseract is surest of reads the rest of the file. A file is read in one language.
- The setting "Recognize text in pictures and scans", in the Search settings, turns it off. It holds for files read from then on.
- Its help page, "Text in pictures and scans", is among the files' pages.

### How it works

| Part | What it does |
| --- | --- |
| `src/index.ts`, `src/recognition.ts` | The runtime half: the adapters, and the job's steps, which read the files as the runtime |
| `src/server.ts` | The server part: keeps the texts and what waits, and hands each picture to a lane |
| `src/workflow.ts` | The job, a Workflow: one step for each half minute of pages |
| `src/workers.ts`, `src/turns.ts` | The two Workers as the server part loads them, and how many run at once |
| `src/background.ts`, `src/background-server.ts` | Files that wait, read a part at a time by one job, and read again by the chain once their text is known; `org.statewalker.transcripts` hears recordings with them |
| `src/ranges.ts`, `src/ranges-worker.ts` | A file read by ranges by a Worker that has no access to it, and a PDF opened that way; `org.statewalker.pdf` reads its text with them |
| `src/extractor.ts`, `src/pdf-pictures.ts` | The first Worker: takes the pictures out of the file with PDF.js, one after the other, and makes them gray |
| `src/worker.ts`, `src/recognize.ts` | The second Worker: runs Tesseract on one picture |

```
file ─▶ extractor ─▶ picture ─▶ server part ─┬▶ lane-1 ─▶ Tesseract ─┐
        (a Worker,   (one at a               ├▶ lane-2 ─▶ Tesseract ─┼▶ text of the page, kept
         one page     time)                  └▶ lane-3 ─▶ Tesseract ─┘
         decoded)
```

- **A PDF is read by ranges.** PDF.js asks for the 32 KB pieces it needs; one of up to 8 MB is asked for at once. The Worker calls the server part for them, which asks the runtime half, the only one that reads files. Each storage reads just that range. PDF.js keeps what it was given, so the PDF is opened anew once it holds 32 MB. Of a scan of 500 MB with 420 pages, opening takes 14 MB, and each page its own picture.
- **Memory doesn't grow with the file or its pages.** The extractor decodes a page only when the picture before it was taken. A black and white scan is a bit a pixel until its gray copy is made. At most three pictures are being read, whether the file has ten pages or a thousand.
- **Pages are read in parallel by lanes**, keyed instances of the server part: each is a Durable Object that loads its own Tesseract and holds one picture. The text of a page is kept as soon as it is read.
- **On a host that runs loaded Workers on the server's own thread, lanes gain nothing**: `workerd` run by yourself. The server part notices that its timers stand still while a picture is read, reads one page at a time there, and leaves the server half a second for others after each.
- **A file is not trusted, and neither PDF.js nor Tesseract can be interrupted**, so each runs in a Worker of its own, which the host's Worker Loader loads with no binding and no network, and which ends with its answer or after a minute. A page that gives no answer is read again by itself; one that gives none then is left without text, and one whose Worker ended is tried three times. After five such pages the rest of the file is given up.
- Workers refuse to compile WebAssembly from bytes. Tesseract's core is given to the Worker as a compiled module.
- A page is read in bands, as the memory that Tesseract takes is never given back. Pages that lie on their side are turned first.

### Limits

- PDFs up to 2 GB, and picture files up to 30 MB, which are held whole; pictures up to 40 million pixels, and 1,000 pages of a PDF. Pictures under 40 pixels either way are icons and lines, and a page of so many pictures that they take over a minute is read as far as it got. A picture of more than 12 million pixels (a Letter or A4 page at 350 dpi) is halved first.
- A page of 300 dpi takes about 4 seconds of a processor. With three lanes on four processors, CellB on Node reads about 30 such pages a minute; it takes some 200 MB for each lane.
- `workerd` run by yourself answers nobody while a page is read: another request may wait those 4 or 5 seconds. It can't stop a file made to keep its reader busy, which blocks the server: give it no `LOADER` when its projects have writers you don't trust.
- A PDF over 30 MB is known by its size, its date and 16 samples of it, not by all its bytes: a copy with another date is read anew.
- A damaged PDF that has lost its table of objects is looked through whole, up to 128 MB.
- Handwriting is not read, and neither are TIFF, WebP and GIF pictures. Pictures inside a page that has text of its own are left out.
- Recognized text has mistakes. It comes as paragraphs, with no headings, lists or tables.
- `workerd` run by yourself ends no loaded Worker and limits none: a crafted file can keep one busy without end.
- A host without a Worker Loader (the in-process host of tests, plain Node) recognizes nothing.
- It has run on Cloudflare's own runtime only locally, under `wrangler dev`. There a Worker has 128 MB of memory, which a large page may exceed; it is then left without text. Whether lanes run in parallel there is not measured.

## Requires

- `@statewalker/core.sdk`, `@statewalker/system.files`, `@statewalker/system.l10n`, `@statewalker/system.workbench` (`HelpSource`), and `@statewalker/fragment.build`, whose chain reads the files again. `tesseract-wasm`, `unpdf`, `fast-png` and `jpeg-js` go into the Worker's bundle (`scripts/build-reader.mjs`).
- A Worker Loader bound as `LOADER` (`worker_loaders` in the application's `wrangler.jsonc`), and the server part (`withServer(ocr, server)`).
- Tesseract and its languages among the application's shipped files. Without them the fragment does nothing.

## Use

```sh
# in the application's folder: once, and after a new version
node ../../fragments/org.statewalker.ocr/scripts/ship-ocr.ts . eng deu
```

It writes `shipped/org.statewalker.ocr/`, which the application's builds take to every host: Tesseract (2 MB) and each language (English 4 MB, German 1.5 MB). It knows `deu`, `eng`, `fra`, `ita`, `nld`, `pol`, `por`, `rus`, `spa` and `ukr`, takes `eng` when none is named, and checks what it downloads. `OCR_MODELS=<folder>` takes the `<language>.traineddata` files from there instead.

```ts
import { withServer } from "@statewalker/core.sdk";
import ocr from "@statewalker/fragment.ocr";
import { server } from "@statewalker/fragment.ocr/server";

export const recognition = withServer(ocr, server); // in the application's catalog
```

A fragment whose files hold pictures of text asks for it in its `MarkdownAdapter`:

```ts
import { TextRecognition } from "@statewalker/fragment.ocr/api";

const found = await workspace
  .getFor(TextRecognition, undefined)
  ?.read({ uri, kind: "pdf", pages: [2, 3] });
// undefined: nothing is recognized here
// { pages: [[2, ["A paragraph.", "Another."]]], pending: true }: page 3 is still being read
```

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its runtime half stands alone; its texts are in German, French and Russian.
- `tests/extractor.test.ts`: the pictures of a page, however a scanner stored them: bits, grays, colours, stencils, strips; pages decoded one by one, and only their ranges read.
- `tests/part.test.ts`: a storage that fails puts a file off, and forgets none.
- `tests/ranges.test.ts`: ranges asked for by a Worker; a storage that fails or is slow, a Worker that ends or hangs; how a large file is told from another.
- `tests/recognition.test.ts`, on Tesseract itself in a thread: a picture and a PDF's scanned pages read in the background, in the language that fits, by several lanes, or one where a Worker holds up the server; a copy known at once; a page that never answers, a Worker that ends, a damaged picture; nothing recognized where it is off or no language is shipped. The first run downloads English and German (`OCR_MODELS` avoids it).
- `fragments/org.statewalker.pdf/tests/hosts/` (`node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare`): a PDF with a scanned page and a picture found by a search on each host, and after a restart; a PDF of 60 MB read by ranges.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.build`](../org.statewalker.build), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.document-tools`](../org.statewalker.document-tools), [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`org.statewalker.pdf`](../org.statewalker.pdf), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`org.statewalker.transcripts`](../org.statewalker.transcripts), [`apps/chat`](../../apps/chat), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
