# @statewalker/fragment.notes

Quick notes: a Notes view where people write, list, copy and remove short notes, and commands that let agents and MCP do the same. The notes live in the fragment's own instance, and other fragments can add their own buttons to the view.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.notes/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | List Notes | read | agent, mcp |  |
| `add` | Add Note | write | agent, mcp |  |
| `new-note` | New Note… | write |  | `empty`, `unavailable` |
| `remove` | Remove Note | write | agent, mcp | `not-found` |
| `copy` | Copy Note | read |  | `not-found` |
| `show` | Notes | read |  |  |

**View types**

`org.statewalker.notes/notes`

**Menu items and keys**

- File: New Note… (`new-note`, key `Ctrl+Alt+N`)
- `system.workbench/statusbar`: New Note (`new-note`); Notes view (`show`)
- View: Notes (`show`)
- `system.workbench/activitybar`: Notes (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.notes/api` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.notes/sort` | `"added"` | Sort (choice, group `notes`) |
| `org.statewalker.notes/copy-buttons` | `true` | Copy buttons (boolean, group `notes`) |

**Halves**

- Server part (its fragment instance): `list`, `add`, `remove`.
- Client half (`../client/client.tsx`): the components `NoteEditor`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- `add` (`{ text }`) adds a note and answers it (`{ id, text, at }`); an empty note is refused as `invalid-input`. `list` answers `{ notes }` in the order they were added; `remove` (`{ id }`) removes one, or fails `not-found` (`{ id }`). These three are agents' and MCP's tools; a reader of the runtime may list but not add, and a stranger reaches nothing.
- `new-note` asks for the text in a dialog when none is given (with no page to ask it fails `unavailable`: give the text; an empty one fails `empty`), then shows a notification whose Undo removes the note. `copy` answers a note's text, for the page to copy, with a notification (`not-found` for no such note). `show` opens the Notes view.
- The view object `notes` (one per runtime, every connection sees the same list): the notes sorted by the `sort` setting (`added` or `alphabetical`), a Copy button on each when `copy-buttons` is on, and a field to add a note. Its tab's title and icon are its view type's. Every change, from whatever caller, reloads it: the server part announces `NotesChanged`.
- The actions point `NoteActions` (`/api`): a fragment that provides one on the workspace gets a button on the Notes view, titled by its own messages (`providers.org.statewalker.notes/action`); the button runs it with the notes and shows its message. `@statewalker/fragment.notes-export` is one.
- The adapter `Notes` (`/api`): the notes, the only gateway to the server part, acting as each call's caller, for this fragment and others.
- The server part keeps the notes in the fragment's instance, so they survive the runtime's sleep.
- The client half (`client/client.tsx`): the component `NoteEditor` (CodeMirror, from `@statewalker/system.files/code-editor`), where the view writes a note (its button or Mod-S runs the view's `add`).
- Texts: English inline, French in the sidecar `org.statewalker.notes.l10n`.

## Requires

- `@statewalker/system.l10n` (`L10n`), `@statewalker/system.workbench` (`Workbench`, for the dialog and notifications), and the runtime's `Views`.
- `@statewalker/core.sdk` (with `./a2ui`; its contract in core.sdk's schema API, no schema library); for the client half, `@statewalker/core.shell.browser`, `@statewalker/system.files/code-editor`, `@statewalker/core.ui.view-shadcn` and React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { withServer } from "@statewalker/core.sdk";
import runtimeHalf from "@statewalker/fragment.notes";
import { AddNote, ListNotes, NewNote, RemoveNote } from "@statewalker/fragment.notes/api";
import { server } from "@statewalker/fragment.notes/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const notes = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, notes], { owner: "alice" });
const bread = await app.run(AddNote, { text: "buy bread" }); // { id, text: "buy bread", at }
await app.run(NewNote, { text: "call Ada" }); // no dialog: the text is given
await app.run(ListNotes); // { notes: [{ text: "buy bread", … }, { text: "call Ada", … }] }
await app.run(RemoveNote, { id: bread.id }); // { id }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer(runtimeHalf, server, { version })` (`apps/notes/catalog.ts`). An application includes it by listing `org.statewalker.notes` in its `Application.fragments`, as the notes application (`apps/notes/application.ts`) does. Another fragment adds a button to the view with `provide(NoteActions, { … })`, as `@statewalker/fragment.notes-export` does.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it with their title, output and descriptions, its tokens are plain data, its menu items are as before, New Note with the notes application's key, `Ctrl+Alt+N`; the runtime half stands alone, its contributions data, and the package pairs it with its server part.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench` and the fragment, Node): notes added, listed, copied and removed, kept across a sleep, an empty one and a missing one refused with their codes; the Notes view follows the notes and adds one; agents and MCP reach `list`, `add` and `remove` but not `show`; a reader lists but adds nothing; a stranger is refused.
- `tests/client.test.tsx` (jsdom): the client half is the one the fragment declares, registers `NoteEditor` (the view's tab is its view type's), and the editor adds what is written, then empties itself.
- The notes also run in the notes application's tests (`apps/notes/tests`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`apps/notes`](../../apps/notes), [`apps/sandbox`](../../apps/sandbox).
<!-- layer:end -->
