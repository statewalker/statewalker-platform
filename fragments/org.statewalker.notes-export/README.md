# @statewalker/fragment.notes-export

Adds an Export button to the Notes view: each export keeps the notes as they were, stamped with the version that made it, and an Exports view lists them. It shows how one fragment adds to another's view, and how a fragment installed into a running runtime keeps its data when removed.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.notes-export/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `export` | Export Notes | write | agent, mcp |
| `list` | List Exports | read | agent, mcp |
| `show` | Exports | read |  |

**View types**

`org.statewalker.notes-export/exports`

**Menu items and keys**

- View: Exports (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.notes/action` | workspace | any |  |

**Halves**

- Server half (its fragment instance): `list`, `add`.
- Client half (`client.ts`): no components of its own.

**Requires**

`org.statewalker.notes/api` (adapter), `system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- An action on `org.statewalker.notes`' actions point (`NoteActions`), titled Export: the Notes view shows it as a button, which exports the notes and says "Exported N notes".
- `export` exports the notes now and answers `{ id, count, version }`; `list` answers `{ exports }`, oldest first, each with its id, time, version and notes. Both are agents' and MCP's tools. A reader of the runtime may list but not export.
- `show` opens the Exports view (in the View menu): one line per export ("N notes, version V, time") and an Export Now button. An export from any caller reloads it.
- The server half keeps the exports in the fragment's own instance. Removing the fragment keeps them, so a reinstall finds them again.
- The client half (`src/client.ts`) names the Exports view's tab in the page by the view's title, with the `download` icon, among the editors.

## Requires

- `@statewalker/fragment.notes` (`Notes` to read the notes, `NoteActions` to add its button).
- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`.
- `@statewalker/core.kernel` (with `./a2ui`).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import notes from "@statewalker/fragment.notes";
import { AddNote } from "@statewalker/fragment.notes/api";
import notesExport from "@statewalker/fragment.notes-export";
import { ExportNotes, ListExports } from "@statewalker/fragment.notes-export/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, notes, notesExport], { owner: "alice" });
await app.run(AddNote, { text: "buy bread" });
await app.run(ExportNotes); // { id: "e1", count: 1, version: "0.1.0" }
await app.run(ListExports); // { exports: [{ id: "e1", at, version: "0.1.0", notes: [{ text: "buy bread", … }] }] }
```

An application includes it by listing `org.statewalker.notes-export` in its `Application.fragments`. The notes application does not: its runtime installs it from its catalog while running.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID` and what it contributes.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `org.statewalker.notes` and the fragment, Node): an export keeps the notes as they were, stamped with its version, across a sleep; the Notes view offers Export and the Exports view lists what it made; a reader lists the exports but makes none.
- `tests/client.test.ts`: the client half names the Exports view's tab.
- `apps/notes/tests/notes-export.test.ts`: installed while the notes runtime runs, then removed (its action and commands go, its exports stay) and installed again.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`org.statewalker.notes`](../org.statewalker.notes), [`system.l10n`](../system.l10n).
- Used by: [`apps/notes`](../../apps/notes).
<!-- layer:end -->
