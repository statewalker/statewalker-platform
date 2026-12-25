# @statewalker/fragment.portable-text

Edits a Markdown file as rich text, built on Portable Text: the note's properties above its text, tables and code edited in place, and a reading view. It reads and writes the file as Markdown. It sits beside the Markdown source editor, and people choose it with Open With or the Markdown editor setting; the notes application opens its notes in it.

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

**Halves**

- Client half (`../client/client.tsx`): the components `RichTextEditor`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- A help page, "Writing a note" (`src/help.ts`), for the Help window.

- The editor (the view type `org.statewalker.portable-text/editor`) is an `Editor` of `.md` and `.markdown` files at priority -5: after the Markdown editor and before the text editor, so it opens when Open With names it or when system.files' setting `system.files/markdown-editor` is `org.statewalker.portable-text/editor`.
- Its view object: the file's path as its title, the Markdown as a draft field every connection shares, `save` (also after a pause in typing) and a status ("Saved …"). A write of the file from anywhere reloads it. Opening it is for a member who may write the file: a reader is refused.
- The client half (`client/client.tsx`): `RichTextEditor` (`text`, `uri`, `placeholder`), on `@portabletext/editor`, rendered with the page's React; Markdown in and out through `@portabletext/markdown`.
  - **Saving** writes only what was edited: every other part of the file (a heading, a paragraph, a whole list, a table) stays letter for letter, and an unchanged document is never written (`client/document.ts`). An edited list or table is written again as a whole, in one spelling (`-` bullets, `_italic_`).
  - **Properties** (the YAML at the top) are lines above the text: a text, a date, a check box or a list, by what each value is. An edit writes its own line and leaves the others as they are (`client/properties.ts`). A value of several lines is edited as its YAML. Insert > Property adds one.
  - **Tables** are edited in their cells, with handles that insert, move and delete rows and columns (`@portabletext/plugin-table`). A Markdown table holds a header row and one line of text a cell, so lines typed in a cell are saved with `<br />` between them.
  - **Code blocks** are edited in place, their language on their corner. What the editor has no blocks for, such as footnotes, math or a list that starts at 3, is a field with its Markdown.
  - **The reading view** (Ctrl+E) shows the same note with nothing to type in: a click follows a link, a task can still be ticked. While writing, Ctrl+click follows a link.
  - **Suggestions while typing** (`client/suggest.tsx`, on `@portabletext/plugin-typeahead-picker`): `[[` lists the project's notes and files, `#` after a name the headings of that note, `![` the pictures, and `/` at the start of a line the blocks to insert. What is chosen is written as a Markdown link or picture, relative to the note or, with the setting, from the top of the project. A name that no note has is offered as a new note. The files are the member's own list (`FindFiles`).
  - **The link field** (Ctrl+K) opens at the selection, with the same suggestions. It takes a web address too, and empty it removes the link.
  - **The card beside a link**, after the pointer rests on it, shows the note it leads to, or the part under its heading. For a note that isn't there it offers Create note.
  - Its **tools** are in the page's toolbox and in the Edit, Format, Insert and View menus (`context.tools`), and its headings in the page's Outline panel.
- `./styles.css`: the tables' styles, which an application imports after the page's own.
- A setting, `links-from-top` ("Links from the top of the project", off): how the links picked while writing are addressed.
- No commands or server part.

## Requires

- `@statewalker/system.files` (`FileContent`, `./addresses`, its commands to find, look at, open and write files) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.sdk` (with `./a2ui`); for the client half, `@statewalker/core.ui.view-shadcn` (the properties' lines), `@portabletext/editor`, `@portabletext/markdown`, `@portabletext/plugin-table` and `@portabletext/plugin-typeahead-picker`, and `marked`, which cuts a file into its parts.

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
- `tests/properties.test.ts`: what each line of the YAML is, and that an edit writes its own line and no other.
- `tests/editor.test.tsx`, in jsdom with the editor: opening a file writes nothing; a ticked task, a property, a code block and a field each write only their part; another writer's text is never respelled; the tools, their keys and the reading view; a link to a missing note offers to make it.
- `tests/links.test.ts`: which notes, headings and pictures are found for what is typed, how their addresses are written, and what a preview holds.
- `tests/markdown.test.ts`: the Markdown round trip in the page: seeded files, what the toolbar makes, an empty document.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a note opened in the rich-text editor shows its text and saves an edit to the file; a reader is refused the editor and the note stays as it was.
- Choosing it as the editor also runs in `apps/files/tests/editors.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes).
<!-- layer:end -->
