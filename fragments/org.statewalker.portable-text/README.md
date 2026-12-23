# @statewalker/fragment.portable-text

Edits a Markdown file as rich text: a WYSIWYG editor with a toolbar, built on Portable Text, that reads and writes the file as Markdown. It sits beside the Markdown source editor, and people choose it with Open With or the Markdown editor setting.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.portable-text/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.portable-text/editor` | resource | text/markdown, ..md, ..markdown | `editor` |

**Halves**

- Client half (`../client/client.tsx`): the components `RichTextEditor`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- The editor (the view type `org.statewalker.portable-text/editor`) is an `Editor` of `.md` and `.markdown` files at priority -5: after the Markdown editor and before the text editor, so it opens when Open With names it or when system.files' setting `system.files/markdown-editor` is `org.statewalker.portable-text/editor`.
- Its view object: the file's path as its title, the Markdown as a draft field every connection shares, Save (and a save after a pause in typing) and a status ("Saved …"). A write of the file from anywhere reloads it. Opening it is for a member who may write the file: a reader is refused.
- The client half (`client/client.tsx`): `RichTextEditor` (`text`, `uri`, `placeholder`), a WYSIWYG editor on `@portabletext/editor` with its toolbar, rendered with the page's React; Markdown in and out through `@portabletext/markdown`. Saving writes only what was edited: every other part of the file (a heading, a paragraph, a whole list, a table) stays letter for letter, and an unchanged document is never written (`client/document.ts`). What the editor has no blocks for, such as the YAML properties at the top, footnotes or a list that starts at 3, shows as a field with its Markdown, saved when the field is left or with Ctrl+Enter. An edited list or table is written again as a whole, in one spelling (`-` bullets, `_italic_`). It gives its headings to the page's Outline panel.
- No commands, settings or server part.

## Requires

- `@statewalker/system.files` (`FileContent`) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.sdk` (with `./a2ui`); for the client half, `@statewalker/core.ui.view-shadcn` and `lucide-react` (the toolbar), `@portabletext/editor`, `@portabletext/markdown` and `@portabletext/toolbar`, and `marked`, which cuts a file into its parts.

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

An application includes it by listing `org.statewalker.portable-text` in its `Application.fragments`, as the files application does.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; its client half is in the package.
- `tests/document.test.ts`: a file unchanged is the same letter for letter (properties, footnotes, link definitions, Windows line ends), and an edit rewrites only its own part.
- `tests/editor.test.tsx`, in jsdom with the editor: opening a file writes nothing, a ticked task and the properties' field write only their part, another writer's text is never respelled.
- `tests/markdown.test.ts`: the Markdown round trip in the page: seeded files, what the toolbar makes, an empty document.
- `tests/toolbar.test.tsx`, in jsdom with the editor: the toolbar is the kit's `Toolbar` named Formatting, its groups apart by separators, undo, redo and inserts as buttons, the marks, lists, quote and link as toggles (`aria-pressed`), one tab stop and the arrow keys between them.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a note opened in the rich-text editor shows its text and saves an edit to the file; a reader is refused the editor and the note stays as it was.
- Choosing it as the editor also runs in `apps/files/tests/editors.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`apps/files`](../../apps/files).
<!-- layer:end -->
