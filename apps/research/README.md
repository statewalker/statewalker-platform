# Research

Put the documents of one subject together, ask questions of them alone, and have pages made from
them: a summary, questions and answers, a timeline, a comparison table, a quiz or a mind map. Every
statement of such a page rests on exact words of a document, one click away.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.research`, "Research", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.members`](../../fragments/system.members), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.reports`](../../fragments/org.statewalker.reports).

**Opens on:** `org.statewalker.chat/sessions` (column), `org.statewalker.chat/start`, `org.statewalker.collections/show`, `system.explorer/show-explorer`, `org.statewalker.reports/show`.

**Hosts:** `browser`.
<!-- provides:end -->

Its page opens on three columns, at phone width one at a time:

- **Collections** ([`org.statewalker.collections`](../../fragments/org.statewalker.collections)): the
  documents of one subject, chosen by folders, files and masks from any project, with whether the
  search has read each. Files, web pages and pasted text are added there, into the collection's own
  folder. The files themselves are the tab behind it.
- **Chats** ([`org.statewalker.chat`](../../fragments/org.statewalker.chat)): a chat rests on the
  collection chosen under it, and its agent then finds and opens nothing else. Documents and reports
  open beside it: Markdown, Word, Excel, PowerPoint, PDF, e-books and pictures. **Save as a page**
  keeps a good answer in the project's folder `answers`.
- **Reports** ([`org.statewalker.reports`](../../fragments/org.statewalker.reports)): what can be made
  of a collection, what is being made, and the reports there are. One whose documents have changed
  says so, and a button makes it again. Another saves one as a Word document, slides or, for a table,
  an Excel workbook.
- **Summaries** ([`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), under
  View): off until the owner turns them on for a project. The model then writes what each file,
  folder and collection is about; the search and the agents use it, and a collection shows it, with
  what to ask first.

It is a list of fragments and a layout, with no code of its own. Its views
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) and
[at phone width](tests/screenshots/3-phone.png).

The sources of an answer or a report are links that open the document at the page, slide, sheet or
heading that says it.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/research.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`: the machine's Chrome if there is
  one, else Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- A model and its key, set by the owner in the page (**Choose a model**, in a chat), for the chats and
  the reports. The collections and the search work without one. On plain Node no agent runs.

## Use

```sh
pnpm --filter "@statewalker/research.app^..." run build   # the packages it uses, from the root
cd apps/research
pnpm build            # workerd/ and web/build/ (PDFium vendored)
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: in the tab
pnpm test             # the application on the in-process host
pnpm browser          # its page on the browser host, as CI runs it
pnpm screenshots      # its views into tests/screenshots/
```

Then, in the page:

1. **New collection**: a title, and the folders or files it holds, one a line (`notes/roof`), or none
   yet.
2. Drop documents on it, or add a web page or a pasted text.
3. **Ask about these documents** starts a chat on it.
4. In Reports, **Make** beside what you want of it.

## Test

- `tests/research.test.ts`: the fragments and the languages of the application, its layout, a collection
  made and read, and a report refused while no model is chosen.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `node scripts/run.ts browser` (the CI job `research (browser)`), with a scripted model: the three
  columns; a collection that starts empty and gets a page of the web; a table made from a collection of Markdown pages, a PDF and a workbook of two offers, each cell with the words it rests on; a source
  opened from it and changed, the report told out of date and made again, then saved as a workbook and as slides; a mind map drawn; a
  source opened at the second page of a PDF; a chat that rests on the
  collection, whose search finds the offers and not the diary beside them;
  its answer saved as a page, whose links open its sources; the summary of the collection and its first
  question.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.members`](../../fragments/system.members), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->
