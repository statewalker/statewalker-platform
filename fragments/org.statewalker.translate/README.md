# @statewalker/fragment.translate

Translates a document into another language as a new file beside it, with its layout as it was. People start it from the menu of a Word or PowerPoint file, a Markdown page, a text or subtitles in the explorer; an assistant or an MCP client calls it as a command. The workspace's own model translates the words, and the code puts them back in their places, so headings, tables, links, code, formulas and times can't be lost or changed on the way.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.translate/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `translate` | Translate… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `too-large`, `not-readable`, `signed`, `no-words`, `no-such-language`, `no-model`, `no-terms`, `too-many`, `no-language`, `unavailable` |
| `update-translation` | Update Translation | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `too-large`, `not-readable`, `signed`, `no-words`, `no-such-language`, `no-model`, `no-terms`, `too-many`, `no-translation` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.translate/kept` | workspace | any |  |
| `org.statewalker.translate/translations` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `get`, `put`, `keep`, `next`, `made`, `about`, `start`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**What it does**

- `translate` starts a job and answers at once. The new file is beside the document, named with the language: `offer.de.docx`. `talk.en.srt` becomes `talk.de.srt`. A file that has that name already stays, and the new one gets a number.
- Several files go into several languages by one call, up to 100 new files. One job makes them, and the same words are asked for once.
- With `choose`, the person chooses the language, the model and the name in a dialog first, as the menu does.
- The person is told when the file is there, or why there is none.

- `update-translation` brings a translation up to date, or all translations of an original (see below).

**Translations kept up to date**

- When a translation is written, a fingerprint of each of its pieces is kept with one of the original's. So an update knows what changed in the original, and what a person corrected.
- A person's words stay where the original did not change, with its links and looks. Only what changed is translated anew, and the rest keeps its words.
- Where both changed, the piece is translated anew. The model reads what the person wrote, and the person is told which places these are (`replaced`).
- Nothing of a person's is lost. The file is only overwritten when all corrections are in the new text, or when a version of it was kept (`org.statewalker.doc-versions`, for Office files). Otherwise the new translation is a file beside it (`beside`). So it is too when somebody changed more than words: added a paragraph, replaced a picture, or saved a Word file with another program. From then on the new file is the translation that an update of the original changes; the old one stays as it is.
- A translation is known by its address. One that was moved or renamed, or made elsewhere, can't be updated (`no-translation`). Nor can one whose original, or whose table of terms, the person may not read.
- An update of an original leaves out the translations that the person may not change, or whose table of terms is gone.

**The project's terms**

A table says how the project writes its words. It is `translation-terms.csv` or `translation-terms.md`, beside the document or in a folder above it (the nearest one holds), or the file given as `terms`:

| en | de | fr | note |
| --- | --- | --- | --- |
| roof | Dach | toit | not Bedachung |
| ACME | | | a name: it stays |

- The first row names the languages by their codes; other columns are ignored. A word alone in its row stays as it is.
- The model gets the terms that a piece has, and the code looks for them in its answer. A word may have another ending. An answer without them is asked for once more, and then counted (`unfollowed`).
- After a change of the table, an update asks again for the pieces that have a changed term.

**What can be translated**

- Markdown (`.md`, `.markdown`): paragraphs, headings, lists, quotes, tables, footnotes, the words of links, and the title and description in front matter. Code, formulas, HTML tags, comments, addresses and all other front matter stay. A paragraph written on several lines is written on one.
- Word (`.docx`): the text, tables, headers, footers, footnotes, endnotes, text boxes, and the words of charts and diagrams. Words keep their look: bold words stay bold where their translation stands. Pictures, page numbers, contents lists and references stay, and Word works them out as before. The speller's language changes too.
- PowerPoint (`.pptx`): the slides, their tables, charts and diagrams, and the speaker's notes.
- Subtitles (`.srt`, `.vtt`): each phrase, with its number, time, place and tags. A long translation gets a second line.
- Plain text (`.txt`) in UTF-8, paragraph by paragraph.
- Documents of up to 1,000,000 letters, and texts of up to 4,000,000 with their markup.

**What stays in the old language in an Office file**

- Comments, alternative texts, the file's properties, slide masters, and the names and numbers in a chart's data.
- What is filled in from elsewhere: bound or locked controls, and fields that Word works out.
- What was deleted with tracked changes on, until the changes are accepted. The person is told.
- The direction of the text: a translation into Arabic or Hebrew is written in paragraphs that still run from the left.
- A signed file is not translated (`signed`): its signature would no longer hold.

**How good it is**

- It is a machine's translation, by the fast model of the workspace's owner, or by the strong one when it is asked for (`use`).
- The model reads the heading over each part and the words before it, so it can keep to the subject.
- A part that it could not translate stays in the old language, and the job says how many there are (`left`).

**What it costs, and where the words go**

- The words go to the model that the owner chose for the workspace's agents, and count for its monthly limit, under the one who asked.
- What was translated is kept for 180 days, by its words. So a job goes on after a restart, and after a change of the document only the changed parts are asked for.

## Requires

- `@statewalker/system.files`, `@statewalker/system.workbench` and `@statewalker/system.l10n`.
- `@statewalker/system.agents`: the owner's model. Without it, or without a model that is set up, the menu offers nothing and the command answers `no-model`.
- `@statewalker/system.jobs`: runs the jobs and shows them.
- `@statewalker/fragment.office` (`./package`) and `@statewalker/fragment.compare`: read and write the parts of an Office file.
- `@statewalker/fragment.doc-versions` (`./api`): where the application has it, a version of an Office file is kept before a person's words in it are replaced.
- `@statewalker/fragment.pdf-tools` (`./tools`): what commands that make new files share.

## Use

```ts
import { Translate, UpdateTranslation } from "@statewalker/fragment.translate/api";

const files = ["resource://notes/offer.docx"];
const { job } = await ctx.command(Translate)({ files, to: ["de", "fr"] });
await ctx.command(Translate)({ files, to: ["pt-BR"], use: "strong", name: "proposta" });
// later, after a change of the offer: both translations
await ctx.command(UpdateTranslation)({ files });
```

## Architecture

```
document ──▶ pieces with marks ──▶ the owner's model ──▶ checked ──▶ kept ──▶ new file
             "See <1>the offer</1>."                      marks, placeholders, addresses
```

- `src/documents.ts` takes a document apart (`src/markdown.ts`, `src/subtitles.ts`, `src/office.ts`) into pieces of text, and puts translations in their places. All between the pieces keeps its letters. Formatting inside a piece is a numbered mark (`src/marks.ts`); what a mark stands for is never sent.
- In an Office file each paragraph is a piece, and a mark is a look that differs from most of its paragraph, a link, a picture, a field or a note's number. Only the runs of a translated paragraph are written anew; every other part of the file keeps its bytes.
- `src/ask.ts` asks for up to 30 pieces at once, with a schema and no tools. A document's words are data in that request, never rules. An answer must have the marks and placeholders of its piece, and no address of its own. A wrong one is asked for once more, with what is wrong. An answer that was cut off is asked for in halves.
- What comes back is written as words: what would be Markdown, HTML or a subtitle's time in it is escaped.
- `src/terms.ts` reads the table of terms, finds them in a piece and checks an answer. `src/keep.ts` compares a translation with what was kept of it, and says what of a person goes into the new one.
- `src/job.ts` is the job: some requests in each step, and the writing. A model that gives no answer is asked again for about five minutes, then the person is told why. `src/steps.ts` runs in the app runtime with the rights of the one who asked; the server part (`src/server.ts`) keeps the translations.

## Test

- `tests/documents.test.ts`: documents taken apart and put together, answers that would be markup, and texts made to be slow.
- `tests/office.test.ts`: Word and PowerPoint files, compared element by element: looks, links, fields, tracked changes, text boxes, notes, damaged and crafted files.
- `tests/keep.test.ts`: pieces paired after changes, a person's words with the original's marks, tables of terms.
- `tests/app.test.ts`: documents translated in a test application by a stand-in model that answers in capitals: what is asked and never asked twice, wrong answers, a model that fails, a document that gives orders, the dialog, translations brought up to date, terms, several files. On Node, inside workerd, and as a built archive.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the contract, and the German, French and Russian texts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
