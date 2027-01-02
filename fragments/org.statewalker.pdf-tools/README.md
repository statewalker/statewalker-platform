# @statewalker/fragment.pdf-tools

Makes new PDF files of the ones in a project: merges several into one, splits one into several, keeps, reorders, leaves out or turns pages, and makes a PDF smaller. It makes a PDF of pictures, and pictures of its pages. It takes words and parts of pages out of a PDF and leaves black boxes there. It fills in forms, and puts a picture of a signature, or one drawn by hand, on a page. It protects a PDF with a password, and makes an open copy of a protected one. People start each tool from the menu of a file in the explorer, and an assistant or an MCP client calls it as a command. The files it is given always stay as they are.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.pdf-tools/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `merge` | Merge PDFs… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `one-file` |
| `split` | Split a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `bad-pages`, `no-page` |
| `arrange` | Arrange Pages of a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `bad-pages`, `no-page`, `nothing-left`, `nothing-asked` |
| `compress` | Compress a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-gain` |
| `from-pictures` | Pictures to PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `not-found`, `not-a-folder`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-pictures`, `bad-picture` |
| `to-pictures` | Pages to Pictures… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `bad-pages`, `no-page` |
| `redact` | Black Out in a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-page`, `nothing-said`, `none-left`, `nothing-found`, `still-there` |
| `read-form` | List the Fields of a PDF Form | read | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-fields` |
| `fill-form` | Fill a PDF Form… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-fields`, `no-field`, `read-only-field`, `bad-answer`, `no-letters` |
| `sign` | Place a Signature on a PDF… | write |  | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-page`, `bad-picture`, `no-picture`, `picture-needed` |
| `protect` | Protect a PDF… | write |  | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-password`, `passwords-differ`, `second-password`, `long-password` |
| `unprotect` | Copy a PDF without Its Password… | write |  | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `wrong-password`, `not-protected`, `limited` |
| `make-searchable` | Make a Scan Searchable | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `no-scans`, `no-recognition` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `org.statewalker.pdf/page-tools` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.pdf-tools/work` | workspace | any |  |
| `org.statewalker.pdf-tools/scan-jobs` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `run`, `start`.
- Host bindings (its server part's context): `ctx.loader`, `ctx.shipped`, `ctx.workflows`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `merge` (`{ files?, name?, folder?, choose? }`) joins 2 to 50 PDFs in the order given. Each file gets a bookmark with its name, over the bookmarks it had.
- `split` (`{ file?, every?, ranges?, folder?, choose? }`) makes a folder with a file for each page, for every so many pages (`every`), or for each range (`ranges`).
- `arrange` (`{ file?, pages?, remove?, turn?, turned?, name?, folder?, choose? }`) makes one new PDF: `pages` are kept in the order written, `remove` are left out, and `turned` (all when absent) are turned by 90, 180 or 270 degrees to the right.
- `compress` (`{ file?, level?, name?, folder?, choose? }`) makes a smaller copy and answers its bytes and those of the source. `level` is `small`, `medium` (when absent) or `high`. When less than 3% would be gained it makes nothing and answers `no-gain`.
- `from-pictures` (`{ files?, paper?, name?, folder?, choose? }`) makes a PDF of 1 to 50 PNG and JPEG pictures, one a page, on `a4` (when absent), `letter`, or pages as large as each picture.
- `to-pictures` (`{ file?, pages?, format?, dots?, folder?, choose? }`) draws pages as `png` (when absent) or `jpeg`, at 36 to 600 dots an inch (150 when absent), in a new folder.
- `protect` (`{ file?, name?, folder? }`) makes a copy that only a password opens (AES-256), and that may be printed and copied or not. `unprotect` makes a copy that opens without one. Each asks the person for the password in a dialog, and with no page it answers `unavailable`. The password is no argument, so it is in no list of calls; neither agents nor MCP reach the two. It is stored nowhere.
- `make-searchable` (`{ file?, name?, folder? }`) makes a copy of a scan whose text can be found, marked and copied. It starts a job and answers its id and how many pages have no text. The job waits for `org.statewalker.ocr` to recognize them, some seconds each, and lays each word over its place in the picture, unseen; then the person is told. The pages look as before, and those that have text are left alone. The text of a full page adds some 10 KB. Asked for again while it works, it answers the same job. Without that fragment, or its languages, it answers `no-recognition`; a scan with more than 1,000 pages without text is `too-large`.
- `redact` (`{ file?, words?, whole?, areas?, look?, matches?, name?, folder?, choose? }`) makes a copy without `words`, and without what stands in `areas` (`{ page, left, top, width, height }`, in points from the upper left corner of the page as it is shown). With `look` it makes nothing and answers where the words are, each place with its number; `matches` takes only the places of these numbers. It answers how many it found, which words are nowhere (`missing`), which pages have words it can't see, in scans, large pictures or fonts that don't name their letters (`unread`: look at these), and which became pictures (`pictures`).
- `read-form` (`{ file? }`) answers the fields of a form: name, label, kind, options and present value. It makes nothing.
- `fill-form` (`{ file?, answers?, fixed?, name?, folder?, choose? }`) makes a copy with `answers`, by the names of the fields. With `fixed` they become a part of the pages, and the copy has no fields.
- `sign` (`{ file?, picture?, areas?, page?, corner?, width?, strokes?, name?, folder?, choose? }`) makes a copy with a picture on a page: in an area, or `width` mm wide (55 when absent) in a `corner` of `page` (the last when absent, below on the right). `strokes` are lines drawn by hand instead. Neither agents nor MCP reach it: only a person signs.
- The new files go beside the PDF, or to `folder`, under a name that nothing has: "contract, merged.pdf", then "contract, merged 2.pdf". No file is ever replaced. When a call fails, what it had written is removed.
- Pages are written as `3, 1-2, 8-`: page 3, then 1 and 2, then 8 to the last. `9-1` goes backwards, and a page may be there twice.
- Without files, a command takes the PDFs, or the pictures, selected in the explorer. With `choose`, as the menus call it, the person chooses in a dialog first, and is asked again when what they wrote can't be done.

**What goes along with a page**

- Its size, its turn, its text and pictures, and its links: a link to a page that is in the result leads there, and one to a page that was left out leads nowhere.
- The bookmarks that lead to a page of the result. Others are dropped.
- The form fields on it, with what was filled in. Two fields of the same name in different files get different names, so that they stay two fields.
- Layers that were hidden stay hidden.
- The title, the author and the dates, when the result comes from one PDF.
- A page that is left out is not in the file, not even unseen: neither its text nor the values of its fields.
- A document's attachments, scripts, page labels and the tags for screen readers are not copied. A digital signature does not hold for the new file.

**What makes a PDF smaller**

- Its pictures get no more pixels than its pages show at 110, 150 or 220 dots an inch, and are written as JPEG. One that something else than a page may show too, such as a pattern or a note, keeps its pixels. One that was JPEG is replaced when that saves 15%; one that had lost nothing, when that saves half, so that drawings with sharp lines stay sharp.
- A picture stays as it is when JPEG can't surely keep it: in CMYK, with a palette, in black and white only, with colours that are left out or read in another way, packed in a rarer way, damaged, smaller than 10 KB, or over 30 million pixels. What is see-through stays so.
- What nothing in the PDF leads to, what the program that made it kept for itself, and its small pictures of the pages are left out. Everything else, such as text, links, forms, attachments and the tags for screen readers, stays. A digital signature does not hold for the copy.

**Pictures**

- A JPEG goes into a PDF as it is, and stands as the camera held it (its EXIF turn). A PNG goes in whole, with what is see-through in it, but without its texts and its colour profile.
- Pages are drawn by PDFium, as the PDF viewer draws them, with what the fields of a form were filled in with. A very large page gets fewer dots, 30 million pixels at most.

**What is blacked out**

- Words are found in any case, over the end of a line, where a hyphen cuts them and where each letter stands in a box of its own, also as parts of longer words unless `whole` says otherwise.
- The letters, the parts of pictures and the lines and shapes under a box are taken out of the page's drawing. A scan is black in the picture itself; the unseen text that a program laid over it goes too. A link in a box goes with it.
- The copy is built anew of what its pages show. In bookmarks and properties █████ stands for a word. A whole address of a link counts, also as `John%20Smith`. Comments, hidden notes, attachments, scripts, tags for screen readers, metadata (also what a photo says of its camera, place and title) and earlier versions are not in it. Fields and notes that are seen become a part of their page.
- The copy is opened and searched again before it is written. Each page is compared with what it was: one that looks different outside the boxes, or that still holds something of a box, becomes a picture of itself at 200 dots an inch, black boxes in it. So does a page with a box that has patterns or soft masks, which can't be cut. A word that is still anywhere else means that nothing is made (`still-there`).
- The width of a box still tells how long a word was.

**Forms and signatures**

- Answers in Latin letters are in Helvetica, which every reader has. Other Latin, Greek and Cyrillic letters are in Roboto, which goes into the file: about 100 KB when the form can be filled in again. Letters of other scripts are refused (`no-letters`).
- A field takes what it says: one of its options, so many letters at most. What was not asked for stays as it is.
- A form's own scripts don't run: sums that it works out by itself are not computed, and dates are not checked. An XFA form's second description is left out, so that it can't say the old answers; one that is XFA alone has no fields here.
- A signature is a picture. It is no digital signature: it proves neither who signed nor that nothing was changed since.
- A digital signature that the PDF had does not hold for a changed copy, and is taken out. Its picture stays. The dialog says so before, and the command answers `signed`.

**Passwords**

- A PDF that may not be printed or copied has a second password, which lifts these limits. Keeping to them is up to the program that opens the PDF.
- `unprotect` keeps to the limits of others: with the password that only opens the PDF it answers `limited`.
- Everything a PDF says is encrypted, its title and author too; only how it is built (how many pages, their sizes) can be seen. Its keys are random numbers of the host.
- Everything else of the PDF stays as it is, but a digital signature does not hold for the copy, and a PDF/A is none any more.

**What is refused**

- `protected`: a PDF that is encrypted, also one that opens without a password but limits what may be done with it.
- `damaged`: a file that is no PDF, or one that was cut off. `bad-picture`: one that is no PNG or JPEG.
- `too-large`: more than 100 MB of files, 10,000 pages, 500 files made, 300 MB made, or a file that takes too long.
- A caller who may not read a file, or may not write in the folder.

**How a PDF is opened**

- Neither a PDF nor a picture is trusted. It is opened in a Worker that the host loads for the call, with no binding and no network, and that is ended afterwards. It is given the bytes of the files and gives back the new ones. A file that makes it run without end, or out of memory, ends that Worker and not the application.
- One call works at a time in a process; up to eight others wait for a minute, then are told that it is `busy`.

## Requires

- `@statewalker/system.files` (`FileContent`, the explorer's menu and selection), `@statewalker/system.workbench` (the dialogs, the notices, the help) and `@statewalker/system.l10n`.
- `@statewalker/fragment.ocr/ranges`, which lends files to a Worker by ranges.
- For `make-searchable` alone: `org.statewalker.ocr` and `org.statewalker.pdf` in the application, its languages shipped (`scripts/ship-ocr.ts` of the first), and a host that runs jobs.
- `@cantoo/pdf-lib`, which reads and writes PDFs, MozJPEG (`@jsquash/jpeg`) and `fast-png` for pictures, `@cantoo/fontkit` with the font Roboto (`assets/`, Apache-2.0) for letters that the standard fonts lack, and PDFium (`@embedpdf/pdfium`), which draws pages, takes words out of them, and takes passwords off. They run in the Worker alone.
- PDFium among the files the application ships, 4.6 MB: `shipPdfium(<its folder>)` of `scripts/ship-pdfium.ts` in its build, as the kitchen sink does. Without it `to-pictures`, `redact` and `unprotect` answer `not-on-this-host`, and the rest works.
- A host with a Worker Loader: workerd, CellB on Node, Bun and in the browser, or Cloudflare. Elsewhere the commands answer `not-on-this-host`.

## Use

```ts
import {
  ArrangePages,
  CompressPdf,
  FillForm,
  MakeSearchable,
  MergePdfs,
  PagesToPictures,
  PicturesToPdf,
  RedactPdf,
  SplitPdf,
} from "@statewalker/fragment.pdf-tools/api";

const { uri } = await ctx.command(MergePdfs)({
  files: ["resource://notes/contract.pdf", "resource://notes/annex.pdf"],
}); // resource://notes/contract, merged.pdf
// without page 4, the last page first
await ctx.command(ArrangePages)({ file: uri, pages: "12, 1-11", remove: "4" });
await ctx.command(SplitPdf)({ file: uri, ranges: "1-3, 4-" });
// { folder: "resource://notes/contract, merged, split", files: [{ uri, pages: 3 }, …] }
const { before, after } = await ctx.command(CompressPdf)({ file: uri, level: "small" });
await ctx.command(PicturesToPdf)({ files: ["resource://notes/receipt.jpg"] });
await ctx.command(PagesToPictures)({ file: uri, pages: "1", dots: 300 });
await ctx.command(RedactPdf)({ file: uri, words: ["John Smith", "+33 1 23 45 67 89"] });
await ctx.command(MakeSearchable)({ file: "resource://notes/scan.pdf" }); // { job, pages: 12 }
await ctx.command(FillForm)({
  file: "resource://notes/order.pdf",
  answers: { name: "Ann Hill", service: "Sweep the chimney", report: true },
  fixed: true,
});
```

An application includes it by listing `org.statewalker.pdf-tools` in its `Application.fragments`.

## Test

- `tests/work.test.ts`: what the tools make, as another reader (PDF.js) sees it: pages, sizes, turns, links, bookmarks, forms and layers; that what was left out is in no stream of the file; damaged, protected and hostile PDFs. It runs on Node and inside workerd.
- `tests/pictures.test.ts`: compressed PDFs, pictures made a PDF and turned, pages drawn.
- `tests/bare.test.ts`: photos without what they say of themselves.
- `tests/redact.test.ts`: words and areas blacked out, and looked for in the text, in every unpacked stream, in fields, comments, bookmarks and properties, and in the pixels of a scan.
- `tests/scans.test.ts`: recognized text where its picture is, in three scripts, as PDF.js reads it; its size; the job; pages that look as before, and a word of a scan blacked out in its picture too. It runs on Node and inside workerd.
- `tests/forms.test.ts`: fields listed, filled in and made a part of their pages; what they refuse; signatures placed on turned and cut pages; the dialogs.
- `tests/found.test.ts`: how words are found in a text.
- `tests/lock.test.ts`: PDFs protected and opened, as PDF.js reads them, and the password looked for in all that is stored or said.
- `tests/app.test.ts`: the commands on a test application, with the Worker they load: names, folders, two calls at once, the dialogs, the explorer's menu, and who may do what.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario merges, arranges and splits a PDF, draws it, makes a smaller PDF of the pictures, and fills in and signs a form, on its hosts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf`](../org.statewalker.pdf), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.document-tools`](../org.statewalker.document-tools), [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`org.statewalker.transcripts`](../org.statewalker.transcripts), [`org.statewalker.translate`](../org.statewalker.translate), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
