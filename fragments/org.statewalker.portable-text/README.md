# @statewalker/fragment.portable-text

Edits a Markdown file as rich text, built on Portable Text: titles, lists, tables, special blocks and code edited in place, live cells that show their result, blocks moved by a handle, and a reading view. It reads and writes the file as Markdown, spelled as the Markdown editor's tools spell it. Markdown files open in it where an application includes it; the setting Markdown editor, or Default Markdown Editor in an editor's View menu, makes another one the default.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.portable-text/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.portable-text/editor` | resource | text/markdown, ..md, ..markdown | `editor` |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.portable-text/links-from-top` | `false` | Links from the top of the project (boolean, group `files.editors`) |
| `org.statewalker.portable-text/run-cells` | `false` | Run the cells of a note (boolean, group `files.editors`) |

**Halves**

- Client half (`../client/client.tsx`): the components `RichTextEditor`; pages `cells`, `cell`.
- Assets: `cells.html`, `cell.html`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- A help page, "Writing a note" (`src/help.ts`), for the Help window.

- The editor (the view type `org.statewalker.portable-text/editor`) is an `Editor` of `.md` and `.markdown` files at priority 5, before the Markdown editor and the text editor. It is the default of system.files' setting `system.files/markdown-editor`; Open With opens a file in another one.
- Its view object: the file's path as its title, the Markdown as a draft field every connection shares, `save` (also after a pause in typing) and a status ("Saved …"). A write of the file from anywhere reloads it. A reader has the note in it to read.
- The client half (`client/client.tsx`): `RichTextEditor` (`text`, `uri`, `placeholder`), on `@portabletext/editor`, rendered with the page's React; Markdown in and out through `@portabletext/markdown`.
  - **Saving** writes only what was edited: every other part of the file (a heading, a paragraph, a whole list, a table) stays letter for letter, and an unchanged document is never written (`client/document.ts`). An edited list or table is written again as a whole, in one spelling (`-` bullets, `_italic_`).
  - **Blocks** (`client/blocks.ts`, `client/block-tools.tsx`): beside each, a plus adds one below and a grip moves it by a drag, or opens what can be done with it (Alt+F10 from the text): mark its selected words, or all of it, turn it into another kind, move, duplicate or delete it. Nothing appears over the text by itself. Markdown typed at the start of a line works too (`#`, `-`, `1.`, `[ ]`, `>`, ```` ```js ````), and each is one step for Undo.
  - **Special blocks**: a quote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`, as GitHub writes them, holds text, lists and code written in place. Another word (`[!INFO]`) is kept and looks as a note. One that holds something else, such as a table, is a field with its Markdown.
  - **Properties** (the YAML at the top) are lines above the text: a text, a date, a check box or a list, by what each value is. An edit writes its own line and leaves the others as they are (`client/properties.ts`). A value of several lines is edited as its YAML. Insert > Property adds one.
  - **Tables** are edited in their cells, with handles that insert, move and delete rows and columns (`@portabletext/plugin-table`). A Markdown table holds a header row and one line of text a cell, so lines typed in a cell are saved with `<br />` between them.
  - **Code blocks** are edited in place, with the code editor's colours, brackets, indentation and undo, their language on their corner. Completions come as one types (`client/code-help.ts`): from the page's language help for JavaScript and TypeScript (`@statewalker/system.files/code-help`, which `org.statewalker.typescript` provides), asked with the note's other cells around the code; else the language's words and the names the note gives a cell. Escape or Ctrl+Enter leaves one, and the arrows go on to the blocks around it. A `mermaid` block is shown as its diagram where the page can draw it (`@statewalker/system.files/diagrams`), its text while it is worked in. What the editor has no blocks for, such as footnotes, math or a list that starts at 3, is a field with its Markdown.
  - **Live cells** (`client/cells/`): a code block whose language is `js cell` (or `ts`, `ojs`, `html`) shows what its code gives. The cells of a note run together in Observable's notebook runtime, with Inputs, Plot, d3 and htl. They are given the note's tables, by the heading above each (`tables.Costs`), and its properties (`properties.grant`), again at each change. The code opens while the cell is worked in: from a press on its result or its button, or as the cursor comes to it, until one goes elsewhere. A pinned cell (`js cell echo`, the pin beside it) keeps it in view, and View > Code of Cells opens them all. A hidden one (`js cell hidden`), and one that shows nothing, is a line with the start of its code, which opens it. The Markdown editor's preview shows the cells of a note with the same pieces (`client/cells/preview.tsx`). Any other code block never runs.
    - They run in frames on an origin of their own, new for each open note, taken as the sandbox takes it (`@statewalker/fragment.sandbox/origin`: `sbx-<id>.localhost` on this machine, else the host's `<meta name="sandbox-origin">`). Without one no cell runs, and the note says so. One frame runs the cells (`cells.html`, `run.ts`), and one shows each result (`cell.html`, `show.ts`). Their pages' policy allows no network, frames or forms, and each stands in a wall (`wall` in `page.tsx`): a document whose policy lets it show its own page and no other, so that a cell can't send what it reads away by leading its frame elsewhere. The page listens only to its own frames, and only for "ready" and a height.
    - What is left: a browser has no policy against direct connections (WebRTC), so a cell written to do so can send the tables and properties of its own note to another computer; it still can't reach the page, the account or another file. A cell that never ends keeps the note's cells busy, and the page too where the host's sandbox origins are of the page's own site.
  - **A note that is a page of a site** (system.files' `BuiltPage`, a notebook) has that page beside it, its cells run there; Page Beside in the View menu puts it away.
  - **The reading view** (Ctrl+E) shows the same note with nothing to type in: a task can still be ticked.
  - **What a search found** is marked in its section, until the reader moves on ([what each kind of file marks](../../docs/reference/found-text.md)). The note and its undo stay as they are.
  - **Links**: a click follows a link in the note's own tab, where Back returns; Ctrl+click or the middle button opens it in a new tab. It opens at the heading (`plan.md#costs`) or the lines (`main.ts#L4-L9`) it names.
  - **A note inside another** (`client/static.tsx`): `![Costs](Roof.md#costs)` on a line of its own shows that note, or its part under a heading, where a picture would be. It is read again when its file changes, and is changed only there; its links and pictures are read from where it is. Shown notes can hold others, three deep and 20 in all, each up to its first 10,000 letters; a note that holds itself is drawn once. Among words, only its name is written, as a link.
  - **Suggestions while typing** (`client/suggest.tsx`, on `@portabletext/plugin-typeahead-picker`): `[[` lists the project's notes and files, `#` after a name the headings of that note, `![` the pictures and the notes to show, and `/` at the start of a line the blocks to insert. What is chosen is written as a Markdown link or picture, relative to the note or, with the setting, from the top of the project. A name that no note has is offered as a new note. The files are the member's own list (`FindFiles`).
  - **The link field** (Ctrl+K) opens at the selection, with the same suggestions. It takes a web address too, and empty it removes the link.
  - **The card beside a link**, after the pointer rests on it, shows the note it leads to, or the part under its heading. For a note that isn't there it offers Create note.
  - Its **tools** are in the page's toolbox and in the File, Edit, Format, Insert and View menus (`context.tools`), and its headings in the page's Outline panel.
- `./styles.css`: the tables' styles, which an application imports after the page's own.
- A setting, `links-from-top` ("Links from the top of the project", off): how the links picked while writing are addressed. Another, `run-cells` ("Run the cells of a note", off): on, the cells of a note run as it opens; off, each note asks first.
- No commands or server part.

## Requires

- `@statewalker/system.files` (`FileContent`, `./addresses`, its commands to find, look at, open and write files) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/fragment.sandbox/origin`, for the cells' frames. The page's host answers those origins with the page's own files, as it does for the sandbox, and must answer nothing else there (no API, no login).
- `@statewalker/core.sdk` (with `./a2ui`); for the client half, `@statewalker/core.ui.view-shadcn` (the properties' lines), `@portabletext/editor`, `@portabletext/markdown`, `@portabletext/plugin-table`, `@portabletext/plugin-markdown-shortcuts` and `@portabletext/plugin-typeahead-picker`, Observable's `notebook-kit`, `inputs` and `plot`, `d3`, `htl`, and `marked`, which cuts a file into its parts.

## Use

```ts
import { Subscriber } from "@statewalker/core.host/testing";
import { withServer } from "@statewalker/core.sdk";
import { testApplication } from "@statewalker/core.host.node/testing";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import portableText from "@statewalker/fragment.portable-text";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  portableText,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/letter.md", text: "# Dear Ada\n\nHello.\n" });
const tab = new Subscriber("tab", await app.connect());
const { surfaceId } = await app.run(OpenResource, { uri: "resource://notes/letter.md", editor: "org.statewalker.portable-text/editor" });
await tab.until(() => tab.model(surfaceId)?.text); // "# Dear Ada\n\nHello.\n"
await tab.write(surfaceId, "/text", "# Dear Ada\n\nHello again.\n");
await tab.act(surfaceId, "save"); // the file now holds the new Markdown
```

An application includes it by listing `org.statewalker.portable-text` in its `Application.fragments`, and by importing its styles in its page's: `@import "@statewalker/fragment.portable-text/styles.css";`, as the notes and files applications do.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its client half is in the package.
- `tests/document.test.ts`: a file unchanged is the same letter for letter (properties, footnotes, link definitions, Windows line ends), and an edit rewrites only its own part.
- `tests/structure.test.tsx` (jsdom): every element of a note (titles, marks, lists, tables, pictures, special blocks, code, cells, rules) made with this editor's tools gives the Markdown that the Markdown editor's tools give, and what is typed, chosen after `/`, moved or dragged the Markdown a person would write.
- `tests/cells-editor.test.tsx` (jsdom): when a cell's code is in view, the pin, a hidden cell, the keys from block to block, completions, diagrams, the page beside a notebook, and the default editor.
- `tests/properties.test.ts`: what each line of the YAML is, and that an edit writes its own line and no other.
- `tests/editor.test.tsx`, in jsdom with the editor: opening a file writes nothing; a ticked task, a property, a code block and a field each write only their part; another writer's text is never respelled; the tools, their keys and the reading view; a link to a missing note offers to make it.
- `tests/embed.test.tsx` (jsdom): a note and a part of one shown inside another, which follow their file; their links; notes that hold one another, one that is not there, and one that holds too many.
- `tests/links.test.ts`: which notes, headings and pictures are found for what is typed, how their addresses are written, and what a preview holds.
- `tests/cells-note.test.ts`, `tests/cells-page.test.tsx`, `tests/cells-run.test.ts`: which blocks are cells and what the note gives them; the frames, whom the page believes, when nothing runs; the cells run again when what they use changes. In a browser: `apps/notes`, `node scripts/run.ts browser`.
- `tests/markdown.test.ts`: the Markdown round trip in the page: seeded files, what the toolbar makes, an empty document.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a note opened in the rich-text editor shows its text and saves an edit to the file; a reader opens it and changes nothing.
- Choosing it as the editor also runs in `apps/files/tests/editors.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.sandbox`](../org.statewalker.sandbox), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes).
<!-- layer:end -->
