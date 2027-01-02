# @statewalker/fragment.reports

Pages the assistant makes from a collection of documents: a summary, questions and answers, a timeline, a comparison table, a quiz, a mind map, or what a project's own recipe asks for. Every statement rests on exact words of a document, which code has compared, and links it; what the documents do not say is left out and counted.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.reports/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `recipes` | Report Recipes | read | agent, mcp |  |
| `make` | Make a Report | write | agent, mcp | `not-found`, `no-recipe`, `no-model`, `nothing`, `not-for-all`, `busy` |
| `again` | Make a Report Again | write | agent, mcp | `not-a-report`, `not-found`, `no-recipe`, `no-model`, `nothing`, `not-for-all`, `busy` |
| `save-as` | Save a Report as an Office File | write | agent, mcp | `not-a-report`, `no-format`, `not-for-all` |
| `retry` | Try a Failed Report Again | write |  | `not-failed`, `not-found`, `no-recipe`, `no-model`, `nothing`, `not-for-all`, `busy` |
| `forget` | Remove a Failed Report | write |  | `not-failed` |
| `remove` | Delete Report | write |  | `not-a-report` |
| `restore` | Bring a Deleted Report Back | write |  | `not-a-report`, `exists` |
| `list` | Reports | read | agent, mcp |  |
| `show` | Reports | read |  |  |

**View types**

`org.statewalker.reports/reports`

**Menu items and keys**

- View: Reports (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.reports/jobs` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `start`, `asked`, `forget`.
- Client half (`../client/client.tsx`): the components `ReportsPanel`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.agents/model` (adapter), `org.statewalker.build/products` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- A report is a Markdown page, `reports/<collection>-<recipe>.md` in the collection's project, so it is changed, versioned, searched, built into a site and deployed as any page is. Its last line, which no reader of Markdown shows, says what it was made of; nothing else is kept of it. Without that line it is a page like any. A table is written as a CSV file beside it too. A mind map is a Mermaid diagram, written by code so that it can always be drawn (by the Markdown view, and by a site of notebooks), and the same as a list with its sources.
- Each number links to its document at the section that holds the quoted words (`../papers/offer.pdf#page-3`), so it opens at that page, slide, sheet or heading.
- `make` (`{ collection, recipe, about? }`) starts it as a job of the caller and answers the job and the page. `about` narrows it, in words. It fails `no-model` before the owner chose a model, `nothing` when no document holds text, `not-for-all` when not everyone who can read the page may read the documents, `busy` while the same page is being made.
- `list` tells of each report whether its documents have changed since (`outdated`), and which are being made. `again` makes one again from its documents as they are now. A page that a person has changed is never replaced: the new one is written beside it (`…-2.md`). The same holds for a table's CSV file that a person wrote or changed.
- `save-as` (`{ report, format }`: `docx`, `xlsx` or `pptx`) saves a report as an Office file beside its page, with `new-document` of `system.files`, where the application has a fragment that makes that format (`org.statewalker.office`); without one it fails `no-format`, and the view offers no button. It replaces no file: the next one is `…-2`. The numbers of the sources stay (`[3]`), with the list of sources at the end, and lose their links; a workbook has the values of the tables alone. The file is a copy, which does not change with the report, and is no document of a collection.
- The job has the rights of the one who asked for it, looked up again as it goes: who may not write the page makes none, and a document they, or another reader of the page, may no longer read ends it before anything is written. An agent held to some files makes reports of those alone; one held to a collection by a chat makes none, since a collection's own file is closed to it.
- A recipe is a title, a shape and instructions. Six are shipped (`recipes` lists them). A project adds its own as a file whose name ends with `.recipe.md`: its properties `title`, `description` and `shape` (`text`, `questions`, `timeline`, `table`, `quiz` or `map`), then the instructions as its text.
- The Reports view (`show`) asks with commands, as the page's member: its data holds only its texts.
- A report that failed stays on the list, with the reason.

## Requires

- `@statewalker/fragment.collections` (its commands): the documents, as the caller may read them.
- `@statewalker/fragment.build` (`Products`): the documents' text, cut in pieces, whatever their type.
- `@statewalker/fragment.sites` (`/checked`): the checks of words, numbers and names, and the request that judges a statement by its sources.
- `@statewalker/system.agents` (`Model`): the owner's fast model reads, the strong one writes and judges. What they use is recorded for this fragment, and stops at the owner's monthly limit.
- `@statewalker/system.files`, `@statewalker/system.jobs`, `@statewalker/system.l10n`, `@statewalker/system.workbench`; a host that runs Workflows.
- For the client half `@statewalker/core.shell.browser`, `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
const { uri: collection } = await app.run(MakeCollection, { title: "House", files: ["notes/papers"] });
const { job, uri } = await app.run(MakeReport, { collection, recipe: "table", about: "the offers for the roof" });
// uri: resource://notes/reports/house-table.md
await app.run(SaveReportAs, { report: uri, format: "xlsx" });
// { uri: "resource://notes/reports/house-table.xlsx", left: ["the text outside the tables"] }
await app.run(ListReports, { collection });
// { reports: [{ uri, title: "Comparison Table: House", state: "current", … }], making: [] }
```

A recipe of a project, `notes/open.recipe.md`:

```md
---
title: Open questions
shape: questions
---
The questions these documents leave open, and who could answer each.
```

An application includes it by listing `org.statewalker.reports` in `Application.fragments`, with `org.statewalker.collections`, `org.statewalker.build` and `system.agents`, as `apps/chat/application.ts` does.

## How a report is made

1. **Documents.** Those of the collection that hold text. One that someone who can read the page may not read is left out, whoever makes it. Reports, their tables, recipes and collections are no documents.
2. **Facts.** The passages are read in up to about 40 requests of 24,000 letters. With more text, each document gives as much of its beginning as the others, and the page says how many were cut. A fact is kept only when its passage holds its quote exactly.
3. **Writing.** One request writes the report from the facts alone, in the recipe's shape. Each thing it says names its facts.
4. **Checks.** Code refuses what names no fact, or a number its facts do not hold and no calculation from them gives; one may take several steps, as a price times a quantity plus VAT. Another request, which sees only a statement, the words it rests on and what stands above these (how the document begins or the names of its columns, the headings, the name of the sheet), judges whether they say it. What fails is left out: a sentence, a cell, a question, an event, a node. A cell left out is marked in the table, so it does not look like one the documents say nothing of, and is empty in the CSV file. The end of the page lists what was left out, each with the reason, 50 at most.

The model does part of the check and can be wrong: the numbers on the page are there for a person to look.

## Test

- `tests/app.test.ts`, on its own test application with a model that follows rules: a report of each shape; invented quotes, wrong numbers and unsupported statements left out and counted; documents that change; a page a person has changed; a project's recipe; a job stopped; what is refused; a document hidden from one reader, before or while the report is made; who may not write there; a table's file a person wrote; a report saved as an Office file; an agent, and one held to some files.
- `tests/contract.test.ts`: the contract, how the text is shared out in requests, formulas in a CSV file, the diagram, and the model's text shown as text.
- `tests/client.test.tsx`: the client half in jsdom, with what a report can be saved as. `tests/l10n.test.ts`: every text in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.sites`](../org.statewalker.sites), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
