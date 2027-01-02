# @statewalker/fragment.notes

Quick notes, and the links between Markdown notes: a Notes view where people write, list, copy and remove short notes; a Links panel that shows what links to the note worked in; links that follow a renamed or moved file; a Tags panel; a map of the notes around the one worked in; a note for each day; and commands that let agents and MCP do the same. Each quick note is a Markdown file of one folder, so the explorer, the search, links and tags see it like any other note. Other fragments can add their own buttons to the view.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.notes/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | List Notes | read | agent, mcp |  |
| `add` | Add Note | write | agent, mcp |  |
| `new-note` | New Note… | write |  | `empty`, `unavailable` |
| `remove` | Remove Note | write | agent, mcp | `not-found`, `nobody-to-ask` |
| `restore` | Restore Note | write |  |  |
| `copy` | Copy Note | read |  | `not-found` |
| `show` | Notes | read |  |  |
| `links` | Links of a Note | read | agent, mcp | `no-index` |
| `mentions` | Mentions of a Note | read | agent, mcp | `no-index` |
| `show-links` | Links | read |  |  |
| `show-links-of` | Links and Mentions | read |  | `no-index` |
| `tags` | Tags of the Notes | read | agent, mcp | `no-index` |
| `tagged` | Notes with a Tag | read | agent, mcp | `no-index` |
| `show-tags` | Tags | read |  |  |
| `map` | Map of a Note's Links | read | agent, mcp | `no-index` |
| `show-map` | Map of Links | read |  |  |
| `daily-note` | Today's Note | write | agent, mcp | `not-a-day`, `no-project`, `no-template` |

**View types**

`org.statewalker.notes/notes`, `org.statewalker.notes/links-panel`, `org.statewalker.notes/links-of`, `org.statewalker.notes/tags-panel`, `org.statewalker.notes/map-panel`

**Menu items and keys**

- File: New Note… (`new-note`, key `Ctrl+Alt+N`); Today's Note (`daily-note`)
- `system.workbench/statusbar`: New Note… (`new-note`)
- View: Notes (`show`); Links (`show-links`); Tags (`show-tags`); Map of Links (`show-map`)
- `system.workbench/activitybar`: Notes (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.notes/api` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.notes/sort` | `"added"` | Sort (choice, group `notes`) |
| `org.statewalker.notes/copy-buttons` | `true` | Copy buttons (boolean, group `notes`) |
| `org.statewalker.notes/update-links` | `true` | Update links when files move (boolean, group `notes`) |
| `org.statewalker.notes/links-below` | `false` | Links under each note (boolean, group `notes`) |
| `org.statewalker.notes/notes-folder` | `"Quick notes"` | Folder of the quick notes (string, group `notes`) |
| `org.statewalker.notes/daily-folder` | `"Daily"` | Folder of the daily notes (string, group `notes`) |
| `org.statewalker.notes/daily-template` | `""` | Template of the daily notes (string, group `notes`) |

**Halves**

- Server part (its fragment instance): `kept`, `add`, `remove`, `filed`, `added`, `gone`.
- Client half (`../client/client.tsx`): the components `NoteEditor`, `NoteLinks`, `LinksOfNote`, `NoteTags`, `NoteMap`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- `add` (`{ text }`) adds a note and answers it (`{ id, text, at }`, the id being its file's address); an empty note is refused as `invalid-input`. The file is named after the note's first line, never over another file. `list` answers `{ notes }` in the order they were added; `remove` (`{ id }`) removes one with its file, or fails `not-found` (`{ id }`). These three are agents' and MCP's tools; a reader of the runtime may list but not add, a caller lists only the files they may read, and a stranger reaches nothing.
- The notes are the Markdown files right in the folder of the setting `notes-folder` (`Quick notes`), in the first project that keeps its files (one in memory does not), also those made there by other means; the newest 500 are listed. An application with no such project keeps the notes in the fragment's instance, their ids then `n1`, `n2`. The first time such notes are read in an application that has one, each becomes a file and keeps its date. While the storage does not take them, they stay where they are and are listed.
- `new-note` asks for the text in a dialog when none is given (with no page to ask it fails `unavailable`: give the text; an empty one fails `empty`), then shows a notification whose Undo removes the note and whose Open shows its file. `copy` answers a note's text, for the page to copy, with a notification (`not-found` for no such note). `show` opens the Notes view.
- The view object `notes-<user>` (`notesViewOf(user)`, one per member, with the notes they may read): the notes sorted by the `sort` setting (`added` or `alphabetical`), an Open button on each, a Copy button when `copy-buttons` is on, and a field to add a note. Its tab's title and icon are its view type's. Every change of a note's file, from whatever caller or editor, reloads it (`NotesChanged`).
- The actions point `NoteActions` (`/api`): a fragment that provides one on the workspace gets a button on the Notes view, titled by its own messages (`providers.org.statewalker.notes/action`); the button runs it with the notes and shows its message. `@statewalker/fragment.notes-export` is one.
- The adapter `Notes` (`/api`): the notes, read and written as each call's caller (`src/quick.ts`), for this fragment and others.
- The server part keeps when each note was added, since a file knows only its last change, and the notes of an application with no project.
- The client half (`client/client.tsx`): the component `NoteEditor` (CodeMirror, from `@statewalker/system.files/code-editor`), where the view writes a note (its button or Mod-S runs the view's `add`). While the view is worked in, the page's toolbox and menus have Add Note, the Markdown editor's Format and Insert tools and what other fragments do with the notes, and its Outline lists the notes and goes to one.
- `links` (`{ uri }`) answers where other notes link to a Markdown note (`backlinks`: the file, the line, its text) and the links written in it (`links`: as written, the file each leads to and whether it is there). `mentions` answers the lines that hold its name without a link. Both are agents' and MCP's tools, name only files the caller may read, answer 200 places of a kind at most (100 mentions; `more` says there may be others), and fail `no-index` in an application without `org.statewalker.build`.
- The links read are GitHub's (`[words](Folder/Lamp%20room.md#part)`, relative to the note, or from the top of the project with a `/`), `[name]: address`, and `[[Lamp room]]`, which names the file of that name nearest to the top of the project. Those in code and in the properties at the top of a note are text.
- `show-links` (View > Links) opens the Links panel, one per member, at the right: it follows the note worked in, as the Outline does, and a click opens a note. It looks for the mentions once their part is opened.
- `show-links-of` (`{ uri }`) shows the same for one note, to stand in a page (a `view` block). The setting `links-below` (off) shows it under every note in its editor, in the slot `BELOW_FILE` (`filling()`).
- When a member renames or moves a file or a folder, the links to it are changed in the notes they may write, and the relative links of a moved note still lead where they did. Only the addresses change; the rest of the text stays as it was. A word in the place of an address that is no path and names no file stays as it is. The path of a file the mover may not see is written nowhere; a mover who does not see every file gets whole paths in the `[[names]]` that change, and a `[[name]]` that means a file they do not see stays. The mover alone is told how many notes changed, and how many keep an old link (one they may not write, or a `[[name]]` that can't hold the new one). The rename waits two seconds for this at most: in a large project whose files were not read yet, it goes on after the answer, also when a fragment is installed meanwhile. The setting `update-links` turns it off. Links from one project to another are left as they are.
- The index is a step (`Step`) of the build fragment's chain: each note's links are kept as written, and follow the changes of the files.
- Texts: English inline, German, French and Russian in the sidecar `org.statewalker.notes.l10n`.
- Removing a note in the view shows a notification whose Undo brings it back.

## Requires

- `@statewalker/system.l10n` (`L10n`), `@statewalker/system.workbench` (`Workbench`, for the dialog and notifications), and the runtime's `Views`.
- `@statewalker/fragment.build` (`Step`, `Products`) and `@statewalker/system.files` (`FileMoves` and the files' commands), for the links; an application without the build fragment has the quick notes alone.
- `@statewalker/core.sdk` (with `./a2ui`; its contract in core.sdk's schema API, no schema library); for the client half, `@statewalker/core.shell.browser`, `@statewalker/system.files/code-editor`, `@statewalker/core.ui.view-shadcn` and React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { withServer } from "@statewalker/core.sdk";
import runtimeHalf from "@statewalker/fragment.notes";
import {
  AddNote,
  DailyNote,
  ListLinks,
  ListNotes,
  ListTags,
  MapLinks,
  NewNote,
  RemoveNote,
} from "@statewalker/fragment.notes/api";
import { server } from "@statewalker/fragment.notes/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const notes = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, notes], { owner: "alice" });
const bread = await app.run(AddNote, { text: "buy bread" }); // { id, text: "buy bread", at }: with system.files, the file Quick notes/buy bread.md
await app.run(NewNote, { text: "call Ada" }); // no dialog: the text is given
await app.run(ListNotes); // { notes: [{ text: "buy bread", … }, { text: "call Ada", … }] }
await app.run(RemoveNote, { id: bread.id }); // { id }
```

In an application that also has `system.files`, `org.statewalker.markdown` and `org.statewalker.build`, the links between its Markdown files:

```ts
await app.run(ListLinks, { uri: "resource://notes/Lamp.md" });
// { backlinks: [{ uri: "resource://notes/a/one.md", line: 3, text: "the [lamp](../Lamp.md)" }], links: [] }
await app.run(ListTags, { uri: "resource://notes/Lamp.md" }); // its project's
// { tags: [{ tag: "roof", notes: 2 }, { tag: "roof/slate", notes: 1 }], more: false }
await app.run(MapLinks, { uri: "resource://notes/Lamp.md" });
// { notes: [{ uri: "resource://notes/Lamp.md", steps: 0 }, …], links: [{ from: 0, to: 1 }], more: false }
await app.run(DailyNote, { date: "2026-12-25" }); // a page's menu gives its own day
// { uri: "resource://notes/Daily/2026-12-25.md", created: true }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer(runtimeHalf, server, { version })` (`apps/notes/catalog.ts`). An application includes it by listing `org.statewalker.notes` in its `Application.fragments`, as the notes application (`apps/notes/application.ts`) does. Another fragment adds a button to the view with `provide(NoteActions, { … })`, as `@statewalker/fragment.notes-export` does.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it with their title, output and descriptions, its tokens are plain data, its menu items are as before, New Note with the notes application's key, `Ctrl+Alt+N`; the runtime half stands alone, its contributions data, and the package pairs it with its server part.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench` and the fragment, Node): notes added, listed, copied and removed, kept across a sleep, an empty one and a missing one refused with their codes; the Notes view follows the notes and adds one; agents and MCP reach `list`, `add` and `remove` but not `show`; a reader lists but adds nothing; a stranger is refused.
- `tests/quick.test.ts`, with the files fragment: each note a file with a name of its own, the order kept after a change and a sleep, the notes kept before there was a project turned into files once, the folder's setting, what a member may not read left out of their list and view, and the view following the files.
- `tests/markdown-links.test.ts`: which links of a text are read and where they lead, what they become when files move, and that a text made to be slow is read at once.
- `tests/links.test.ts`, with the build, files and Markdown fragments: the links to a note and those in it, its mentions, what a member may not read left out, and links that follow a renamed note, a moved note and a moved folder.
- `tests/markdown-tags.test.ts`: which tags of a text and its properties are read, and that a text made to be slow is read at once.
- `tests/tags-map-daily.test.ts`: the tags of a project and their notes, the notes on a map and its bound, what a member may not read left out of both, and the daily note made once, in its folder, from its template.
- `tests/client.test.tsx` (jsdom): the client half is the one the fragment declares, registers `NoteEditor` (the view's tab is its view type's), and the editor adds what is written, then empties itself; the Links, Tags and Map panels show what the commands answer and open a note, by click or key; no two notes of a map are drawn on one another.
- The notes also run in the notes application's tests (`apps/notes/tests`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.markdown`](../org.statewalker.markdown), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/sandbox`](../../apps/sandbox).
<!-- layer:end -->
