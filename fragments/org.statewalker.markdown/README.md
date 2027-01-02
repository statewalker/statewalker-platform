# @statewalker/fragment.markdown

Edits Markdown files: an editor with the source in CodeMirror beside a live preview, a note's outline, the notes opened last, and the note as an HTML article. People use the editor; agents and the JSON API read outlines, list recent notes and save through commands.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.markdown/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `recent` | Recent notes | read | agent |
| `outline` | Outline | read |  |
| `save` | Save | write |  |

**View types**

`org.statewalker.markdown/note`, `org.statewalker.markdown/editor`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.markdown/outline` | resource | text/markdown |  |
| `system.files/markdown` | resource | text/markdown, ..mdx |  |
| `org.statewalker.markdown/recent` | workspace | any |  |
| `org.statewalker.markdown/html` | resource | text/markdown | `html` |
| `org.statewalker.markdown/editor` | resource | text/markdown, ..md, ..markdown | `editor` |
| `org.statewalker.markdown/note` | resource | text/markdown, ..md, ..markdown | `inline` |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.markdown/theme` | `"plain"` | Preview theme (choice, group `editor.markdown`) |

**Halves**

- Server part (its fragment instance): `list`, `opened`.
- Client half (`client.ts`): the components `MarkdownEditor`, `MarkdownNote`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- `outline` (`{ uri }`) answers the note's headings, `[{ level, text }]`, for anyone who may read it.
- `recent` answers the last five notes opened in the workspace, kept in the fragment's instance across a sleep and filtered to what the caller may read (`access.check` where the list is kept). It is an agent's tool.
- `save` (`{ uri, text }`) writes the note after checking the caller may write it, and answers its outline and a status ("Saved …"). It is for agents and the JSON API; the editor saves through its own view object.
- The editor (the view type `org.statewalker.markdown/editor`, the `Editor` of `.md` and `.markdown` files): the text as a shared field, Save (and a save after a pause in typing), and the status. Its headings, as typed, are in the page's Outline panel (View > Outline); going to one shows it in the source and the preview. While it is worked in, the page's toolbox and menus have all it does: Save in File, Find and Go to Line in Edit, the marks, headings, lists and quote in Format (each taken off when it is there already), a table, a code block, a live cell or a rule in Insert, and in View the layout (Edit, Split, Preview) and the folds. Any write of the note, from this editor, another connection or a command, reloads it. Opening a note adds it to the recent list.
- What a search found is marked in the source and in the preview, until the reader moves on ([what each kind of file marks](../../docs/reference/found-text.md)).
- A note that its project's build makes a page of (a notebook: system.files' `BuiltPage`) has that page beside its text in place of the preview, and breakpoints beside its lines (a click there, or F9). Any other note keeps the preview, where a code block marked `cell` runs and a sample never does.
- `resource+html://<project>/<path>.md` (`Html`): the note rendered with `marked` as `<article class="theme-<theme>">`, themed by the setting `org.statewalker.markdown/theme` (`plain` or `notes-light`).
- Adapters in `/api`: `Outline` on a `text/markdown` resource, and `RecentNotes` on the workspace.
- system.files' `MarkdownAdapter` for `.md`, `.markdown` and `.mdx` files: a section for each heading, its Markdown as it is written, its blocks in Portable Text without the properties at the top.
- The client half (`./client`): `MarkdownEditor`, the source in CodeMirror beside the preview in an Edit, Split or Preview layout the browser remembers. The preview runs the note's live cells (`js cell` code blocks) where the application has the rich-text editor, which draws them (system.files' `./cells`), after the same question and under the same setting; only the parts of a preview whose text changed are drawn anew. A `mermaid` code block is drawn as a diagram (`src/diagrams.ts`): Mermaid is loaded when a text has one, and the diagram is shown as a picture, which runs no script and loads nothing from other sites; one that can't be drawn keeps its code, with the reason under it. `./formatting` gives the Format and Insert tools and their keys to another CodeMirror editor of Markdown (the Notes view). Links to files open them with `OpenResource`, `#heading` links scroll, images are read through the runtime, the properties at the top are shown as they are, and a todo (`- [ ]`) is ticked in the preview: its line changes as if typed there, so it is saved after the pause and Undo takes it back. Its `contributes(link)` provides `Outline` on the client's Workspace over the `outline` command.
- A link to a file may name a section after its `#`, by its key: a heading's words (`plan.md#the-budget`), a page of a PDF (`offers.pdf#page-3`), a slide or a sheet by its title. It opens the file there. A key the file does not have opens it at its start.
- system.files' setting `system.files/markdown-editor` chooses the editor of Markdown files: the rich text (`org.statewalker.portable-text`) where the application has it, unless Default Markdown Editor, in this editor's View menu, makes it this one.
- Special blocks (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) are in the Insert menu, and drawn as such in the preview. The preview's diagrams are given to other editors too (`@statewalker/system.files/diagrams`).

## Requires

- `@statewalker/system.files` (`FileContent`, `OpenResource`, `./content` to read a note as a document, and `./code-editor` for the editor) and `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.sdk` (with `./a2ui`), `marked` for the HTML and the preview, and `mermaid` for the diagrams.
- Its settings (the theme) are changed through `system.workbench`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { withServer } from "@statewalker/core.sdk";
import runtimeHalf from "@statewalker/fragment.markdown";
import { OutlineOf, RecentOf, SaveMarkdown } from "@statewalker/fragment.markdown/api";
import { server } from "@statewalker/fragment.markdown/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const markdown = withServer(runtimeHalf, server);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  markdown,
], { owner: "alice" });
const NOTE = "resource://notes/plan.md";
await app.run(WriteFile, { uri: NOTE, text: "# Plan\n\n## Steps\n" });
await app.run(OutlineOf, { uri: NOTE }); // [{ level: 1, text: "Plan" }, { level: 2, text: "Steps" }]
await app.run(OpenResource, { uri: NOTE }); // opens its editor
await app.run(RecentOf); // ["resource://notes/plan.md"]
await app.run(SaveMarkdown, { uri: NOTE, text: "# Plan\n\n## Done\n" }); // { outline, status: "Saved resource://notes/plan.md" }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer`. An application includes it by listing `org.statewalker.markdown` in its `Application.fragments`, as the files, notes, chat and code-studio applications do.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it, and its client half and assets are in the package.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a note's outline and its HTML rendition follow its writes; a note opened in its editor shows its text, saves, the open editor follows the write, and it is listed among the notes opened last across a sleep; a stranger neither reads a note's outline nor saves it.
- `tests/diagrams.test.ts` (jsdom): a diagram drawn for the light and the dark theme, left as it is while text beside it is typed, and one that can't be drawn.
- `tests/tasks.test.ts` (jsdom for the editor): each todo's source line as the preview draws them (nested, numbered, quoted; none in a code block, none where two lines could be it), the one character a tick changes, and a box of the preview ticking its line, in notes with Windows line ends too, and after the note changed elsewhere.
- `tests/formatting.test.ts` (jsdom): Bold and Link put around the selection, and Bold taken off again.
- Opening, saving and the HTML view also run in the files and notes applications' tests.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
