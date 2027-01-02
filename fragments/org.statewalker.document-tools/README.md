# @statewalker/fragment.document-tools

Makes new documents of the ones in a project. It writes PDF files from Markdown, saves a document in another format (PDF, Word, PowerPoint or Markdown), and joins several documents of any types into one, each a chapter of it. People start it from the menu of a document in the explorer; an assistant or an MCP client calls it as a command. The documents it is given always stay as they are.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.document-tools/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `convert` | Save in Another Format… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `not-readable`, `no-format`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `same-format` |
| `join` | Join Documents into One… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `not-readable`, `no-format`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `one-only` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.files/document-editor` | resource | ..pdf |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.document-tools/work` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `run`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `new-document` of `system.files` makes a `.pdf` too, with the pictures its text names. `paper` is `a4` (when absent) or `letter`; `contents` begins it with a table of contents; `chapters` begins a new page with each heading of the first level.
- `convert` (`{ files?, format?, paper?, contents?, folder?, choose? }`) writes documents as `pdf` (when absent), `docx`, `pptx` or `md`. One gets a new file beside it, or in `folder`: "welcome.pdf", then "welcome 2.pdf". Several get a new folder, each under its own name. No file is ever replaced.
- `join` (`{ files?, format?, name?, paper?, contents?, folder?, choose? }`) writes several documents as one, in the order of the list. Each is a chapter: under its own title when it begins with the only one it has, else under its file's name with its headings a level down. In PDF and Word each begins on a new page.
- It reads what the application's fragments read: Markdown, plain text, Word, PowerPoint, Excel, OpenDocument, PDF, web pages and e-books. Word and PowerPoint files are made where the application has a fragment that makes them (`org.statewalker.office`); the dialog offers only formats that can be made.
- Of several documents, those that can't be read are left out, and named in `left` with the reason. When nothing can be made of any, the call fails, and no folder is left.
- `without` names what could not be written into a file: a picture that is not there, or letters the font lacks.
- Without files, a command takes the documents selected in the explorer. With `choose`, as the menus call it, the person chooses in a dialog first, and is asked again when what they chose can't be done.

**What stays of a document**

- Its words, headings, lists, tasks, tables, quotes, code and links. Headings are a PDF's bookmarks too, and a link to a heading leads to its page.
- Not its layout: fonts, colours, columns, headers and footers.
- Pictures are kept when Markdown names them: PNG and JPEG in a PDF. Those inside a Word, PowerPoint or PDF file are not.
- A PDF's pages are put together as they are by `merge` of `org.statewalker.pdf-tools`, not by `join`.

**A PDF's look**

- Roboto, and Roboto Mono for code: Latin, Greek and Cyrillic letters. Arrows, check marks and lines are written with plain signs (`->`, `[x]`, `|`); letters that both fonts lack, such as Chinese ones and emoji, are empty boxes, and named.
- A table that is longer than a page repeats its head. One of many columns has smaller letters, so that it stays on the page.
- A heading doesn't stand alone at the end of a page. Each page has its number when there are several.

**What is refused**

- `not-readable`: a document that is damaged, has a password or holds no text.
- `too-large`: a text of more than 700,000 letters (some 400 pages), or one that takes too long. A picture of more than 40 megapixels is left out.
- `same-format`: a document that is of that format already.
- A caller who may not read a document, or may not write in the folder.

**How a PDF is made**

- A Worker that the host loads for it lays out the pages, with no binding and no network, and is ended afterwards. A text that makes it run without end, or out of memory, ends that Worker and not the application.
- One is made at a time in a process; others wait for a minute or longer, then are told that it is `busy`.

## Requires

- `@statewalker/system.files` (`DocumentEditor`, `MarkdownAdapter`, `new-document`, the explorer's menu and selection), `@statewalker/system.workbench` (the dialogs, the notices, the help) and `@statewalker/system.l10n`.
- `@statewalker/fragment.pdf-tools` (`./tools`, `./tools-server`, `./tools-worker`): how commands that make new files lend others to a Worker.
- `pdfmake`, and the fonts Roboto and Roboto Mono (Apache-2.0, [assets](assets/README.md)). They run in the Worker alone.
- A host with a Worker Loader: workerd, CellB on Node, Bun and in the browser, or Cloudflare. Elsewhere a PDF answers `not-on-this-host`; the other formats are made.

## Use

```ts
import { ConvertDocuments, JoinDocuments } from "@statewalker/fragment.document-tools/api";
import { NewDocument } from "@statewalker/system.files/api";

await ctx.command(NewDocument)({
  uri: "resource://notes/offer.pdf",
  markdown: "# Offer\n\nThe tiles come in May.\n",
});
const files = ["resource://notes/offer.md", "resource://notes/budget.xlsx"];
await ctx.command(ConvertDocuments)({ files: files.slice(0, 1), format: "docx" });
const { uri } = await ctx.command(JoinDocuments)({ files, name: "The roof", contents: true });
```

An application includes it by listing `org.statewalker.document-tools` in its `Application.fragments`.

## Test

- `tests/work.test.ts`: what PDF.js finds in the PDFs made: words in their order, links, bookmarks, pictures, long and wide tables, chapters with a table of contents, letters that are missing.
- `tests/app.test.ts`: the commands on a test application, with the Worker they load: names, folders, documents left out, the dialogs, the explorer's menu, and who may do what. It runs on Node and inside workerd.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario saves and joins documents on its hosts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
