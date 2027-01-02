# @statewalker/fragment.office

Opens office files in viewers drawn in the page: Word documents, Excel workbooks, CSV tables and PowerPoint presentations. Whoever may write a Word document edits it in its viewer or in a second editor, DOCX Editor, and a PowerPoint presentation in PPTX Editor; an assistant changes Word, Excel, CSV and PowerPoint files by command and makes them from Markdown; the viewers of the other formats only show them. The viewers' engines are Extend's (`@extend-ai/react-docx`, `react-xlsx`, `react-pptx`, MIT), those of DOCX Editor and PPTX Editor are EigenPal's (the free packages of `@docx-editor.dev` and `@pptx-editor.dev`, Apache 2.0): both work in the page and send the file nowhere. It also reads the content of Word, Excel, PowerPoint and OpenDocument files as documents, for the assistant and the other fragments. It has no server part.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.office/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `read-cells` | Read the Cells of a Sheet | read | agent, mcp | `not-a-table`, `no-sheet`, `no-range`, `unreadable` |
| `can-edit` | Office: May Edit | read |  |  |
| `prepare-save` | Office: Before a Save | write |  |  |

**View types**

`org.statewalker.office/document-viewer`, `org.statewalker.office/docx-editor`, `org.statewalker.office/sheet-viewer`, `org.statewalker.office/slides-viewer`, `org.statewalker.office/pptx-editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.office/document-viewer` | resource | application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/msword, ..docx, ..dotx, ..docm, ..dotm, ..doc, ..dot, ..odt, ..ott | `editor` |
| `org.statewalker.office/docx-editor` | resource | application/vnd.openxmlformats-officedocument.wordprocessingml.document, ..docx, ..dotx, ..docm, ..dotm | `editor` |
| `org.statewalker.office/sheet-viewer` | resource | application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, text/csv, text/tab-separated-values, ..xlsx, ..xlsm, ..xls, ..csv, ..tsv | `editor` |
| `org.statewalker.office/slides-viewer` | resource | application/vnd.openxmlformats-officedocument.presentationml.presentation, application/vnd.ms-powerpoint, ..pptx, ..pptm, ..ppsx, ..potx, ..ppt, ..odp, ..otp | `editor` |
| `org.statewalker.office/pptx-editor` | resource | application/vnd.openxmlformats-officedocument.presentationml.presentation, ..pptx, ..pptm, ..ppsx, ..potx | `editor` |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/markdown` | resource | ..docx, ..docm, ..dotx, ..dotm, ..xlsx, ..xlsm, ..xltx, ..xltm, ..pptx, ..pptm, ..ppsx, ..potx, ..odt, ..ott, ..ods, ..ots, ..odp, ..otp |  |
| `system.files/document-editor` | resource | ..docx, ..docm, ..dotx, ..dotm |  |
| `system.files/document-editor` | resource | ..xlsx, ..xlsm |  |
| `system.files/document-editor` | resource | ..pptx, ..pptm |  |
| `system.files/document-editor` | resource | ..csv, ..tsv |  |

**Halves**

- Client half (`../client/client.tsx`): the components `OfficeDocumentViewer`, `OfficeDocxEditor`, `OfficeSheetViewer`, `OfficeSlidesViewer`, `OfficePptxEditor`.

**Requires**

`runtime/access` (adapter), `system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- What each viewer opens, by MIME type or extension: the Document Viewer `.docx`, `.dotx`, `.docm`, `.dotm`, `.doc`, `.dot`, `.odt` and `.ott`; the Spreadsheet Viewer `.xlsx`, `.xlsm`, `.xls`, `.csv` and `.tsv`; the Presentation Viewer `.pptx`, `.ppt`, `.odp` and `.otp`. The engines call their OpenDocument support experimental. A CSV file still opens as text with "Open with".
- **Editing a Word document** (`.docx`, `.docm`, `.dotx`, `.dotm`): text, bold, italic, underline and strike, paragraph styles, lists, alignment, links, pictures and tables (their rows and columns in the context menu). The tools are in the toolbox and in the File, Edit, Format and Insert menus while the document is the one worked in. `can-edit` answers whether the caller may write the file; without it the viewer is as before.
- **A save** is asked for (Ctrl+S, the toolbox, File), and the toolbox says "Not saved", "Saving…" or "Saved". `prepare-save` first checks that the file is still the one edited, then keeps a version of it, where the application has `org.statewalker.doc-versions`; when none can be kept, the person is asked. A file changed elsewhere meanwhile is a question: keep mine, or take theirs. The version taken first holds what "keep mine" replaces.
- **DOCX Editor** (`docx-editor`) opens the same four kinds of Word file with "Open With…", and can be made the default of an extension ("Configure Default Editor…"). It has the Document Viewer's tools, under the same names and keys, and more: headers, footers and page numbers, footnotes, fonts, sizes, colors, highlight, line spacing, superscript, page breaks, the page's size and margins ("Page setup…"), find and replace (Ctrl+F). It writes the whole file itself and keeps what it doesn't know, so nothing is merged. In a document of hundreds of pages a letter appears faster there. The tools of the paragraph worked in open from the handle in its margin, as in the Document Viewer; nothing of the engine's stands over the text.
- **DOCX Editor shows no tracked changes and no comments**: its free packages can't. A document that holds any is only read there, which a line above it says, with a button to the Document Viewer (`client/reviewed.ts`). The sold packages of the same maker are not used, and `tests/licenses.test.ts` of the repository refuses them.
- **PPTX Editor** (`pptx-editor`) changes a presentation (`.pptx`, `.pptm`, `.ppsx`, `.potx`): it is chosen with "Open With…", and the Presentation Viewer stays the one that opens a presentation unasked. Slides are added, moved, duplicated, hidden, deleted and given another layout; text boxes, shapes, lines, pictures and tables are put on them, colored, ordered, lined up and grouped; text has the Word editors' tools, with the same names and keys; the speaker notes are typed under the slide (`client/notes-master.ts` gives a presentation that never had notes the notes master they need). A slide has one of five transitions, and a shape one of thirteen animations; any other in the file is kept. "Present" shows the slides on the whole screen, without playing transitions and animations. The tools of a selected shape stand beside it, those of a text open from the handle before it.
- **What PPTX Editor doesn't draw**: charts, SmartArt and embedded objects are boxes on the slide, which a line above it says, with a button to the Presentation Viewer, and stay in the file as they are. The engine writes the whole file itself and keeps what it doesn't know.
- The editors save alike (`client/saving.tsx`: an engine gives its model and its file), and share a document's unsaved edits: open in both, it is one text, as in two tabs of one editor.
- **What can be typed in**: the Document Viewer's engine doesn't let a paragraph be changed where a picture placed freely stands beside a form control, a note or another picture; typing there says so. A form control beside a picture in the line or a formula can be typed around, by the repository's `patches/react-docx.patch`.
- **What a save of the Document Viewer writes** (`client/word-file.ts`): the engine leaves footnotes, comments, bookmarks, fields, formulas, content controls, tracked changes, section and page breaks, symbols, drawn shapes, embedded objects and properties it doesn't know out of a paragraph it changed. So its file is not the one saved: it is compared with what the engine makes of the unedited file, both as read and with every paragraph written anew, and only what differs from both is written into the file on disk, paragraph by paragraph, cell by cell and property by property, on that file's structure. A picture keeps its crop and outline, and takes a new size, place or description. An embedded object, or a shape in Word's older drawing format, keeps its size. A drawing moved to another place, which the engine writes as a new picture, is found by its image and is the original there. A form field keeps its control around the new value; one that shows the document's data is no longer linked to it once it has another value, which is told, as Word would show the old value again. The unedited file is the one that was opened, for as long as the document is open: Undo goes back past a save. In a text too long and too unlike to be compared, what is not found again is told, not taken for deleted. A part that was not edited keeps its bytes. What still cannot be kept is named before the file is written. On screen, a note's number is gone from a paragraph that was formatted until the document is opened again.
- A document closed with unsaved edits keeps them in the page, says so, and has them when it is opened again; the browser asks before the page itself is left. Open in two tabs, a document has one text: the tab in front goes on with what was typed in the other, and of two in sight only one can be typed in at a time. Tracked changes and comments are shown, not answered.
- A document is shown in pages, with its comments and tracked changes when their buttons are on; a presentation as its slides, one under another. Both have a page number to type, thumbnails, and a zoom that can follow the width or the page. A workbook is shown as a grid with its formulas' values, charts, images and a tab per sheet.
- A CSV or TSV file is made into a workbook of one sheet in the page (`client/csv.ts`), so it has the same grid. Every value stays the text it is in the file ("007"). The separator is the one its first line uses (`,`, `;`, tab or `|`); the text is UTF-8, UTF-16 with its mark, or Windows-1252.
- The view's data names the file by its `uri`, with a `rev` that changes when the file does, and its texts in `labels` (de, fr, ru in `org.statewalker.office.l10n`); never the file's bytes, which the client half reads through the runtime's content route, as the page's member. A changed file is read again.
- The controls are in the page's toolbox, under the menu bar, and in the View menu (thumbnails, previous and next, zoom, comments, tracked changes), while the viewer is the document worked in. The page's Outline panel (View > Outline) lists a document's headings, a workbook's sheets or a presentation's slides by title; choosing one goes there, and the one being read is marked. Under them it shows the pages of a document, or the slides, as thumbnails, in the two editors too. In DOCX Editor's thumbnails a picture is an empty box, as its engine keeps the picture to itself, and they follow an edit once typing stops. The viewers' own strip of thumbnails is off until its button is pressed.
- The toolbox's "…" menu lists what other fragments offer on the file (`FileActions` of `system.explorer`), such as its versions; without an offer there is no menu.
- A file that is damaged, protected by a password or not supported is said to be so. A workbook over 100 MB is not opened, nor a CSV file of more than about 4 million values.
- **What a search found** is marked where a result opens: the words in the section of a Word document (in both editors) and on the slide, the cells of a sheet. The marks are never in the file, and go when the reader moves on ([what each kind of file marks](../../docs/reference/found-text.md)).
- **The content of a file** (`src/content/`) is given by a `MarkdownAdapter` (system.files), on every host and without the engines: `read-document` answers with it. A Word or OpenDocument text has a section for each heading, with its lists, bold, italic, struck text, links, tables, and its footnotes at the end; deleted text, comments, headers and footers are left out. A workbook has a section for each sheet, of at most 100 rows, under the sheet's first row: values as they are shown (dates as `2026-01-31`), and a formula where the file holds no result. A presentation has a section for each slide, with its notes as quotes. Its place in the file (sheet and rows, slide) is in the section.
- **Changing a Word document by command** (`src/word/`): the fragment gives a `DocumentEditor` (system.files) for `.docx`, `.docm`, `.dotx` and `.dotm`, on every host and without the engines, so `edit-document` replaces words, adds paragraphs, headings, lists and tables written in Markdown, takes out a paragraph or a table, and fills a table's cell. A place is named by a section of `read-document` and the words themselves. Only the text of the change is written: the rest of the document's part, and every other part, stays as it is, byte for byte. New text takes the look of the words it replaces, and new paragraphs the document's own styles and lists. A list written next to a list joins it.
- What such a change refuses: words that are not there or are in several places; words that Word works out itself (a field's result, a control tied to data); a page or column break among the replaced words; words in a drawn shape or a locked control; a signed document; and, unless the edit says `lose`, taking out a paragraph, table or cell that holds more than words, with the list of what would be lost. A comment, a note or a picture among replaced words stays. The words of footnotes can be replaced; headers and footers can't be changed. The changes are not recorded as tracked changes, also where the document asks for them. `org.statewalker.doc-versions` keeps the document as it was first, where the application has it.
- **A Word document made from Markdown** (`new-document`, `.docx`): headings, paragraphs, bold, italic, struck text, code, quotes, lists in lists, tables, links and pictures (PNG, JPEG, GIF), with Word's own styles, so its outline works. With `chapters` each heading of the first level begins a new page. A picture that is not found is left out and named in the answer. A link to a file beside the document becomes plain text.
- **An Excel workbook made from Markdown** (`new-document`, `.xlsx`): a sheet for each table, named by the heading over it, its first row kept in sight with a filter. A number, a percentage or a date (`2026-03-01`) is one there and is shown as it is written; everything else stays text ("007", "1,200"), and nothing becomes a formula. A cell that is one link leads there. A Markdown text without tables is a sheet of its lines. The text outside the tables, and pictures, are left out and named in the answer.
- **A presentation made from Markdown** (`new-document`, `.pptx`): the first title is the title page, with the paragraph under it when it is short; each heading of the first two levels, and each line (`---`), begins a slide. Text, lists, code, tables and pictures are placed one under another, and what does not fit goes on on the next slide under the same title, a table with its first row again. How much fits is reckoned from the number of letters, with no font measured. A table keeps its first 28 columns. Links in titles and in a table's cells become text.
- **Changing a workbook by command** (`src/excel/`, `.xlsx` and `.xlsm`): `edit-document` sets cells by their names (`set-cells`: numbers, texts, dates, shares, formulas), adds rows under the last one in its look (`add-rows`), and adds a sheet (`add-sheet`). A table made with "Format as Table" grows with its rows. Styles, charts, macros and the other sheets keep their bytes. `read-cells` gives the names: a sheet as a table with the columns' letters and the rows' numbers, a formula beside its result, and a range of it when asked. Excel works out the formulas when it opens the file: those that depend on a changed cell, also through others, a name or a table, lose the result they had and are read as formulas until then; the answer and the approval say how many.
- What a change of a workbook refuses: a cell merged into another; a cell filled with others by one formula; the name of a table's column; a protected sheet and a signed file; rows under a sheet that ends with its totals; a formula Excel could not read, one that names a sheet or a table that is not there, one whose results fill more cells (`FILTER`, `SORT`, `LET`), and one that reaches outside of the file (`WEBSERVICE`). Rows are not put between others, and the copies a pivot table keeps are refreshed in Excel.
- **Changing a CSV file by command** (`src/csv/`, `.csv` and `.tsv`): the same `set-cells` and `add-rows`. Only the fields that change are written, with the file's own separator, quotes, line ends and encoding. It takes no formulas, and in an older encoding (a Windows one) no letter that the encoding has not.
- **Changing a presentation by command** (`src/powerpoint/`, `.pptx` and `.pptm`): `edit-document` replaces words of slides, of their tables and of their notes (`replace`), which keep their look. A slide is named by its section in `read-document`. Words in a field (a date, a slide's number) and in a shape that keeps a second copy of its text are refused; charts, SmartArt and pictures are not read, and stay. Slides are neither added nor taken out.
- A file is not trusted: reading one stops at 100 MB, 32 MB unpacked, 2 seconds, 2 million characters or 200,000 paragraphs, runs and cells (empty ones between others too), and says it is too large. The older `.doc`, `.xls` and `.ppt` are not read this way; a file with a password says it is protected.
- Each viewer is a module of its own, loaded the first time such a file is opened, with its engine (8 to 15 MB of WebAssembly, and the fonts the file needs). The page's build writes the engines' workers, WebAssembly, fonts and stylesheet beside its chunks (`@statewalker/devkit.app.node`).

## Requires

- `@statewalker/fragment.compare` (its `/archive` and `/xml`: a document's parts, read within bounds).
- `@statewalker/fragment.doc-versions` (`SaveVersion`'s token only: the fragment itself is optional).
- `@statewalker/system.files` (`FileContent`, the file's bytes; `MarkdownAdapter` and its library `/content`; `DocumentEditor`) and `@statewalker/system.l10n` (`L10n`, the viewers' texts).
- `@statewalker/core.sdk` (with `./a2ui`). The client half draws with `@statewalker/core.ui.view-shadcn` in `@statewalker/core.shell.browser`'s tree, React being the page's; `@tanstack/react-virtual` keeps a long strip of thumbnails light, and `fflate` writes a CSV's workbook.
- `@statewalker/fragment.office/frame` is the viewers' frame (the toolbox controls and their entries of the View menu, the strip of thumbnails, reading the file) for another fragment's client half, as `org.statewalker.pdf`'s; that half gives it the page (`setPage`) and the texts.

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

A workbook's cells are read by their names, then set:

```ts
const budget = "resource://notes/budget.xlsx";
await app.run(NewDocument, { uri: budget, markdown: "| Item | Euros |\n| --- | --- |\n| Tea | 3 |\n" });
await app.run(ReadCells, { uri: budget }); // cells: "| | A | B |\n…| 2 | Tea | 3 |"
await app.run(EditDocument, {
  uri: budget,
  edits: [
    { do: "set-cells", cells: [{ cell: "B2", value: 4 }] },
    { do: "add-rows", rows: [["Sum", "=SUM(B2:B2)"]] },
  ],
}); // { changed: 2, stale: 1, … }: Excel works out one formula when it opens the file
```

With `EditDocument`, `NewDocument` and `ReadDocument` of `@statewalker/system.files/api`, a document is made, read and changed by command:

```ts
const uri = "resource://notes/offer.docx";
await app.run(NewDocument, { uri, markdown: "# Offer\n\nThe tiles come in May.\n" });
const { sections } = await app.run(ReadDocument, { uri }); // [{ key: "offer", title: "Offer", … }]
await app.run(EditDocument, {
  uri,
  edits: [
    { do: "replace", section: "offer", old: "in May", new: "in June" },
    { do: "add", section: "offer", markdown: "- Kitchen\n- Hall" },
  ],
}); // { uri, size, changed: 2, version: "kept" } where the application keeps versions, else "none"
```

`@statewalker/fragment.office/package` is for a fragment that changes the parts of an Office file itself, as the translations do: `archiveOf` and `OfficeFile` read and write its parts within limits, `treeOf` gives the elements of a part by their places in its text, and `spliced` writes some of them anew and leaves every other byte.

An application includes it by listing `org.statewalker.office` in its `Application.fragments`, and its `src` and `client` folders among its stylesheet's sources, as the files and chat applications do.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; the client half it declares is in the package.
- `tests/app.test.ts`, on its own test application: each kind of file opens in its viewer, by its `uri` and with no bytes in its model; a write gives a new `rev`; a stranger opens nothing; every text is in every language.
- `tests/content.test.ts`: what each format gives as a document, the same for the same bytes; files made to harm their reader, refused in time; `read-document` on a Word file.
- `tests/commands.test.ts`: who may edit; a version kept before a save, a file changed meanwhile, a version that cannot be kept, no versions at all.
- `tests/word-file.test.ts` (jsdom): what a save keeps of the file, on documents and exports written by hand.
- `tests/editing.test.tsx` (jsdom, the engine replaced by a stand-in): unsaved edits, saving, conflicts, failures, a document closed and opened again, or open in two tabs, or going from one editor to the other.
- `tests/docx-tools.test.tsx` (jsdom): DOCX Editor's tools on its own engine, by what the saved file holds; an insertion replaces no selected words.
- `tests/pptx.test.tsx` (jsdom): speaker notes in PPTX Editor as the page shows it: in a presentation that had none, in one closed right after typing, and while a word is composed.
- `tests/pptx-tools.test.tsx` (jsdom): PPTX Editor's tools on its own engine, by what the saved file holds: slides, shapes, tables, text.
- `tests/reviewed.test.ts`: which documents DOCX Editor only reads.
- `tests/word-edit.test.ts`: each change made in a Word document and the rest of its text the same, byte for byte; what is refused, and why; a document made from Markdown read back.
- `tests/make.test.ts`: workbooks and presentations made from Markdown and read back: numbers, dates and text, sheet names, long texts and tables over several slides with nothing lost, pictures.
- `tests/excel-edit.test.ts`: cells read by their names and set in the file's own parts, all else the same byte for byte; the formulas that lose their results; rows into a table; what is refused; formulas read and moved.
- `tests/csv-edit.test.ts`: only the fields that change are written; separators, quotes, line ends and encodings kept.
- `tests/engine.test.tsx`: the Word engine itself, as patched: a paragraph with a form control and a formula can be typed in.
- `tests/powerpoint-edit.test.ts`: words replaced over their runs in slides, tables and notes, in the look they have.
- `tests/edit-document.test.ts`: `edit-document` and `new-document` on the test application: the version kept first, changes sent at once, pictures beside the document, and what fails.
- `tests/csv.test.ts`: CSV text into rows (quotes, separators, encodings), and rows into a workbook.
- `tests/client.test.tsx` (jsdom, the engines replaced by stand-ins): the client half registers the declared components; a file is read through the content route, and again at a new revision; one that cannot be read says so; the page number and the zoom steps, in the toolbox; the "…" menu lists the actions offered on the file and runs the chosen one, and is absent without any.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.pdf`](../org.statewalker.pdf), [`org.statewalker.translate`](../org.statewalker.translate), [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
