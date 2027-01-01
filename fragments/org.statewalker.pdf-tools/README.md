# @statewalker/fragment.pdf-tools

Makes new PDF files of the ones in a project: merges several into one, splits one into several, and keeps, reorders, leaves out or turns pages. People start each tool from the menu of a PDF in the explorer, and an assistant or an MCP client calls it as a command. The PDFs it is given always stay as they are.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.pdf-tools/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `merge` | Merge PDFs… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `one-file` |
| `split` | Split a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `bad-pages`, `no-page` |
| `arrange` | Arrange Pages of a PDF… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `protected`, `damaged`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `bad-pages`, `no-page`, `nothing-left`, `nothing-asked` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.pdf-tools/work` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `run`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `merge` (`{ files?, name?, folder?, choose? }`) joins 2 to 50 PDFs in the order given. Each file gets a bookmark with its name, over the bookmarks it had.
- `split` (`{ file?, every?, ranges?, folder?, choose? }`) makes a folder with a file for each page, for every so many pages (`every`), or for each range (`ranges`).
- `arrange` (`{ file?, pages?, remove?, turn?, turned?, name?, folder?, choose? }`) makes one new PDF: `pages` are kept in the order written, `remove` are left out, and `turned` (all when absent) are turned by 90, 180 or 270 degrees to the right.
- The new files go beside the PDF, or to `folder`, under a name that nothing has: "contract, merged.pdf", then "contract, merged 2.pdf". No file is ever replaced. When a call fails, what it had written is removed.
- Pages are written as `3, 1-2, 8-`: page 3, then 1 and 2, then 8 to the last. `9-1` goes backwards, and a page may be there twice.
- Without files, a command takes the PDFs selected in the explorer. With `choose`, as the menus call it, the person chooses in a dialog first, and is asked again when what they wrote can't be done.

**What goes along with a page**

- Its size, its turn, its text and pictures, and its links: a link to a page that is in the result leads there, and one to a page that was left out leads nowhere.
- The bookmarks that lead to a page of the result. Others are dropped.
- The form fields on it, with what was filled in. Two fields of the same name in different files get different names, so that they stay two fields.
- Layers that were hidden stay hidden.
- The title, the author and the dates, when the result comes from one PDF.
- A page that is left out is not in the file, not even unseen: neither its text nor the values of its fields.
- A document's attachments, scripts, page labels and the tags for screen readers are not copied. A digital signature does not hold for the new file.

**What is refused**

- `protected`: a PDF that is encrypted, also one that opens without a password but limits what may be done with it.
- `damaged`: a file that is no PDF, or one that was cut off.
- `too-large`: more than 100 MB of files, 10,000 pages, 500 files made, 300 MB made, or a file that takes too long.
- A caller who may not read a file, or may not write in the folder.

**How a PDF is opened**

- A PDF is not trusted. It is opened in a Worker that the host loads for the call, with no binding and no network, and that is ended afterwards. It is given the bytes of the files and gives back the new ones. A file that makes it run without end, or out of memory, ends that Worker and not the application.
- One call works at a time in a process; up to eight others wait for a minute, then are told that it is `busy`.

## Requires

- `@statewalker/system.files` (`FileContent`, the explorer's menu and selection), `@statewalker/system.workbench` (the dialogs, the notices, the help) and `@statewalker/system.l10n`.
- `@statewalker/fragment.ocr/ranges`, which lends files to a Worker by ranges.
- `@cantoo/pdf-lib`, which reads and writes PDFs. It runs in the Worker alone.
- A host with a Worker Loader: workerd, CellB on Node, Bun and in the browser, or Cloudflare. Elsewhere the commands answer `not-on-this-host`.

## Use

```ts
import { ArrangePages, MergePdfs, SplitPdf } from "@statewalker/fragment.pdf-tools/api";

const { uri } = await ctx.command(MergePdfs)({
  files: ["resource://notes/contract.pdf", "resource://notes/annex.pdf"],
}); // resource://notes/contract, merged.pdf
// without page 4, the last page first
await ctx.command(ArrangePages)({ file: uri, pages: "12, 1-11", remove: "4" });
await ctx.command(SplitPdf)({ file: uri, ranges: "1-3, 4-" });
// { folder: "resource://notes/contract, merged, split", files: [{ uri, pages: 3 }, …] }
```

An application includes it by listing `org.statewalker.pdf-tools` in its `Application.fragments`.

## Test

- `tests/work.test.ts`: what the tools make, as another reader (PDF.js) sees it: pages, sizes, turns, links, bookmarks, forms and layers; that what was left out is in no stream of the file; damaged, protected and hostile PDFs. It runs on Node and inside workerd.
- `tests/app.test.ts`: the commands on a test application, with the Worker they load: names, folders, two calls at once, the dialogs, the explorer's menu, and who may do what.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario merges, arranges and splits a PDF on its hosts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.ocr`](../org.statewalker.ocr), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
