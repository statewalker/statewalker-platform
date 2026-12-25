# @statewalker/fragment.office

Opens office files in viewers drawn in the page: Word documents, Excel workbooks, CSV tables and PowerPoint presentations. It reads files and never changes them. The engines are Extend's (`@extend-ai/react-docx`, `react-xlsx`, `react-pptx`, MIT): WebAssembly in the page, which sends the file nowhere. It also reads the content of Word, Excel, PowerPoint and OpenDocument files as documents, for the assistant and the other fragments. It has no commands and no server part.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.office/document-viewer`, `org.statewalker.office/sheet-viewer`, `org.statewalker.office/slides-viewer`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.office/document-viewer` | resource | application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/msword, ..docx, ..dotx, ..docm, ..dotm, ..doc, ..dot, ..odt, ..ott | `editor` |
| `org.statewalker.office/sheet-viewer` | resource | application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, text/csv, text/tab-separated-values, ..xlsx, ..xlsm, ..xls, ..csv, ..tsv | `editor` |
| `org.statewalker.office/slides-viewer` | resource | application/vnd.openxmlformats-officedocument.presentationml.presentation, application/vnd.ms-powerpoint, ..pptx, ..ppt, ..odp, ..otp | `editor` |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/markdown` | resource | ..docx, ..docm, ..dotx, ..dotm, ..xlsx, ..xlsm, ..xltx, ..xltm, ..pptx, ..pptm, ..ppsx, ..potx, ..odt, ..ott, ..ods, ..ots, ..odp, ..otp |  |

**Halves**

- Client half (`../client/client.tsx`): the components `OfficeDocumentViewer`, `OfficeSheetViewer`, `OfficeSlidesViewer`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- What each viewer opens, by MIME type or extension: the Document Viewer `.docx`, `.dotx`, `.docm`, `.dotm`, `.doc`, `.dot`, `.odt` and `.ott`; the Spreadsheet Viewer `.xlsx`, `.xlsm`, `.xls`, `.csv` and `.tsv`; the Presentation Viewer `.pptx`, `.ppt`, `.odp` and `.otp`. The engines call their OpenDocument support experimental. A CSV file still opens as text with "Open with".
- A document is shown in pages, with its comments and tracked changes when their buttons are on; a presentation as its slides, one under another. Both have a page number to type, thumbnails, and a zoom that can follow the width or the page. A workbook is shown as a grid with its formulas' values, charts, images and a tab per sheet.
- A CSV or TSV file is made into a workbook of one sheet in the page (`client/csv.ts`), so it has the same grid. Every value stays the text it is in the file ("007"). The separator is the one its first line uses (`,`, `;`, tab or `|`); the text is UTF-8, UTF-16 with its mark, or Windows-1252.
- The view's data names the file by its `uri`, with a `rev` that changes when the file does, and its texts in `labels` (de, fr, ru in `org.statewalker.office.l10n`); never the file's bytes, which the client half reads through the runtime's content route, as the page's member. A changed file is read again.
- The controls are in the page's toolbox, under the menu bar, while the viewer is the document worked in. The page's Outline panel (View > Outline) lists a document's headings, a workbook's sheets or a presentation's slides by title; choosing one goes there.
- The toolbox's "…" menu lists what other fragments offer on the file (`FileActions` of `system.explorer`), such as its versions; without an offer there is no menu.
- A file that is damaged, protected by a password or not supported is said to be so. A workbook over 100 MB is not opened, nor a CSV file of more than about 4 million values.
- **The content of a file** (`src/content/`) is given by a `MarkdownAdapter` (system.files), on every host and without the engines: `read-document` answers with it. A Word or OpenDocument text has a section for each heading, with its lists, bold, italic, struck text, links, tables, and its footnotes at the end; deleted text, comments, headers and footers are left out. A workbook has a section for each sheet, of at most 100 rows, under the sheet's first row: values as they are shown (dates as `2026-01-31`), and a formula where the file holds no result. A presentation has a section for each slide, with its notes as quotes. Its place in the file (sheet and rows, slide) is in the section.
- A file is not trusted: reading one stops at 100 MB, 32 MB unpacked, 2 seconds, 2 million characters or 200,000 paragraphs, runs and cells (empty ones between others too), and says it is too large. The older `.doc`, `.xls` and `.ppt` are not read this way; a file with a password says it is protected.
- Each viewer is a module of its own, loaded the first time such a file is opened, with its engine (8 to 15 MB of WebAssembly, and the fonts the file needs). The page's build writes the engines' workers and WebAssembly beside its chunks (`@statewalker/devkit.app.node`).

## Requires

- `@statewalker/fragment.compare` (its `/archive` and `/xml`: a document's parts, read within bounds).
- `@statewalker/system.files` (`FileContent`, the file's bytes; `MarkdownAdapter` and its library `/content`) and `@statewalker/system.l10n` (`L10n`, the viewers' texts).
- `@statewalker/core.sdk` (with `./a2ui`). The client half draws with `@statewalker/core.ui.view-shadcn` in `@statewalker/core.shell.browser`'s tree, React being the page's; `@tanstack/react-virtual` keeps a long strip of thumbnails light, and `fflate` writes a CSV's workbook.
- `@statewalker/fragment.office/frame` is the viewers' frame (the toolbox controls, the strip of thumbnails, reading the file) for another fragment's client half, as `org.statewalker.pdf`'s; that half gives it the page (`setPage`) and the texts.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import office from "@statewalker/fragment.office";
import files from "@statewalker/system.files";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  office,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/people.csv", text: "id;name\n007;Anne\n" });
await app.run(OpenResource, { uri: "resource://notes/people.csv" }); // { surfaceId } of its viewer
```

An application includes it by listing `org.statewalker.office` in its `Application.fragments`, and its `src` and `client` folders among its stylesheet's sources, as the files and chat applications do.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; the client half it declares is in the package.
- `tests/app.test.ts`, on its own test application: each kind of file opens in its viewer, by its `uri` and with no bytes in its model; a write gives a new `rev`; a stranger opens nothing; every text is in every language.
- `tests/content.test.ts`: what each format gives as a document, the same for the same bytes; files made to harm their reader, refused in time; `read-document` on a Word file.
- `tests/csv.test.ts`: CSV text into rows (quotes, separators, encodings), and rows into a workbook.
- `tests/client.test.tsx` (jsdom, the engines replaced by stand-ins): the client half registers the declared components; a file is read through the content route, and again at a new revision; one that cannot be read says so; the page number and the zoom steps, in the toolbox; the "…" menu lists the actions offered on the file and runs the chosen one, and is absent without any.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.compare`](../org.statewalker.compare), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.pdf`](../org.statewalker.pdf), [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files).
<!-- layer:end -->
