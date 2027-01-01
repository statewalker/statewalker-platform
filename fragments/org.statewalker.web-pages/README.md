# @statewalker/fragment.web-pages

Turns web pages, pasted text and e-books into documents of a project. A web page is kept as a Markdown file with its main text, its address and the date it was read, and can be read again later to learn what changed. Pasted text becomes a Markdown file under a title. An e-book in the EPUB format is read chapter by chapter, so the search, the wikis and an assistant can find and cite its passages.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.web-pages/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `add-page` | Add a Web Page… | write | agent, mcp | `not-an-address`, `not-public`, `unreachable`, `refused`, `not-a-page`, `needs-a-browser`, `too-large`, `no-text`, `bad-uri`, `storage-unavailable`, `not-a-folder`, `no-folder`, `unavailable` |
| `add-text` | Add Pasted Text… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `not-a-folder`, `no-folder`, `empty`, `unavailable` |
| `read-again` | Read the page again | write | agent, mcp | `not-an-address`, `not-public`, `unreachable`, `refused`, `not-a-page`, `needs-a-browser`, `too-large`, `no-text`, `bad-uri`, `storage-unavailable`, `no-page`, `edited` |

**View types**

`org.statewalker.web-pages/ebook-reader`

**Menu items and keys**

- File: Add a Web Page… (`add-page`); Add Pasted Text… (`add-text`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.web-pages/ebook-reader` | resource | application/epub+zip, ..epub | `editor` |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.web-pages/page-source` | workspace | any |  |
| `system.files/markdown` | resource | application/epub+zip, ..epub |  |

**Halves**

- Client half (`client.ts`): the components `EbookReader`.

**Requires**

`runtime/access` (adapter), `system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**Web pages**

- `add-page` (`{ address?, folder? }`) reads one page and writes its main text as Markdown: headings, paragraphs, lists, tables, quotes and code, with links made absolute. Menus, advertisements and pictures are left out. The file's properties hold the title, the address, the date (`read`) and, where the page says them, its author, its site and its date of publication. Without an address it asks for one; without a folder it takes the one chosen in the explorer.
- The same address added to the same folder again reads the page into the file it already has, unless that file was edited: then it becomes a second file.
- `read-again` (`{ uri, replace? }`) reads the page of a kept file again. It answers the paragraphs that were added and removed (the first 20 of each, and their numbers), and writes the file. A page that did not change leaves the file untouched. A file that a person edited since, its text or its properties, even while the page was being read, is replaced only when they agree, or with `replace`.
- Pages are read when a person or an agent asks, one at a time, never on a schedule. An agent's call goes through the assistant's rules for commands that write, which ask the person unless they were changed.

**What is not read**

- An address that is not public (`not-public`): names and numbers of a local network, of the machine itself or of a cloud's own services. An address with a password in it is refused as well (`not-an-address`). Every redirect is checked too. On Node and Bun the address a name leads to is checked at the moment of the connection. On workerd and Cloudflare the network itself allows public addresses only; `wrangler dev` sends requests through your computer, so there only the names are checked.
- A page that shows its text only once a browser has run its scripts (`needs-a-browser`). The message says to copy the text and paste it.
- A page that asks to sign in: pages are read without anyone's accounts.
- More than 8 MB, more than 5 redirects, or an answer that takes over 30 seconds.
- In a browser runtime, only the sites that allow other sites to read them answer.

**Pasted text**

- `add-text` (`{ text?, title?, folder? }`) keeps a text as Markdown under its title, or its first line. A second text with the same title gets a file of its own.

**E-books**

- `.epub` files are documents for `system.files`' `MarkdownAdapter`, so `read-document`, the search and the wikis read them. Chapters follow the book's reading order. A section starts at a heading, or where the table of contents says when the book has no headings.
- A book protected against copying, one whose archive is damaged, or one with more than two million characters answers as any document that can't be read.

- Opening a book shows it a chapter at a time (`EbookReader`, the client half), with a list of its chapters. A citation opens the book at its chapter, and the view keeps the chapter it was left at. Pictures are left out.

**A source of your own**

- The adapter `PageSource` (`read(address, signal)`) gives the bytes of a page. A fragment that provides it with a higher priority replaces the network: pages read through a real browser, or a company's own network. The adapter answers one request; redirects, sizes and the reading of the text stay here.

## Requires

- `@statewalker/system.files` (`FileContent`, `ProjectFiles`, `MarkdownAdapter`, the explorer's menu), `@statewalker/system.workbench` (the dialogs, the notices, the help) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/fragment.compare/archive`, which unpacks a book within limits.
- `@mozilla/readability` on `linkedom` finds the main text of a page; `htmlparser2` reads the HTML of pages and books.
- `@statewalker/fragment.markdown/render`, which draws a chapter as the Markdown preview draws a text.
- The network, for web pages. E-books and pasted text need none.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import webPages from "@statewalker/fragment.web-pages";
import { AddPage, AddText, ReadAgain } from "@statewalker/fragment.web-pages/api";
import files from "@statewalker/system.files";
import { ReadDocument } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  webPages,
], { owner: "alice" });
const folder = "resource://notes";
const page = await app.run(AddPage, { address: "https://en.wikipedia.org/wiki/Tide", folder });
// { uri: "resource://notes/Tide.md", title: "Tide", length: … }
await app.run(ReadAgain, { uri: page.uri }); // { changed: false, added: [], removed: [], … }
await app.run(AddText, { text: "Call the harbour.", title: "To do", folder });
await app.run(ReadDocument, { uri: "resource://notes/Moby Dick.epub" }); // its text, by chapter
```

An application includes it by listing `org.statewalker.web-pages` in its `Application.fragments`, and its `src` folder among its stylesheet's sources.

## Test

- `tests/slow.test.ts` and `tests/plain.test.ts`: pages made to be slow are read in time.
- `tests/app.test.ts`: the commands on a test application: a page and a text kept, read again with and without changes, an edited file, the dialogs, the explorer's menu, an e-book read by `read-document`, and what a reader or an agent may do.
- `tests/source.test.ts`: how a page is read: redirects, sizes, time, character sets, pages that need a browser, short pages that do not.
- `tests/address.test.ts`: which addresses are public, in every way a number can be written.
- `tests/html.test.ts`: HTML to text: headings, lists, tables, code, links; crafted pages stay within the limits.
- `tests/epub.test.ts`: the chapters of a book, with and without headings, in both versions of the format; protected and damaged books.
- `tests/client.test.ts` (jsdom): the reading view: chapters one at a time, a cited chapter, the one it was left at, a book that can't be read.
- `tests/contract.test.ts`: the fragment's id is its api's `ID`.
- They run on Node; the readers and the application run on workerd too, and the built package is tested as an archive.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.markdown`](../org.statewalker.markdown), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.collections`](../org.statewalker.collections), [`apps/chat`](../../apps/chat), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
