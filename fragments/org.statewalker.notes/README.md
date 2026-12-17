# @statewalker/fragment.notes

The fragment `org.statewalker.notes`: quick notes kept in the fragment's own instance, a notes view following its settings (Sort, Copy buttons), commands for people, agents and MCP. It is statewalker-platform's old `apps/notes` demo rebuilt on the platform (statewalker/statewalker-root#831).

## Provides

- Commands, `org.statewalker.notes/<local>`: `list`, `add`, `remove` (exposed to agents and MCP); `new-note` (asks the text in a dialog when absent, then a notification whose Undo removes the note); `copy`; `show` (the notes view).
- Adapters (`@statewalker/fragment.notes/api`): `Notes` (the notes, for other fragments) and the actions point `NoteActions`: a fragment that provides one gets a button on the notes view.
- The view object `notes` (one per runtime), of the view type `org.statewalker.notes/notes`; it lists the notes as the settings say, and every change reloads it.
- The settings group `notes`; settings `org.statewalker.notes/sort` (`added` or `alphabetical`) and `org.statewalker.notes/copy-buttons`.
- Menus: View › Notes, File › New Note… (`Ctrl+Alt+N`); the status bar's New Note and, while the notes view is in front, "Notes view"; the activity bar's Notes.
- A server half (`server.ts`, one per app runtime): the notes, which survive its sleep.
- A client half (`client/client.tsx`): the component `NoteEditor` (CodeMirror, from `@statewalker/system.files/code-editor`), where the notes view writes a note (its button or Mod-S runs the view's `add`), and the notes view's tab (its own title in the interface language, an icon, among the editors).
- Texts: English inline, French in the sidecar `org.statewalker.notes.l10n-fr`.

## Requires

- `@statewalker/system.l10n` (`L10n`), `@statewalker/system.workbench` (`Workbench`, the dialog and notifications).
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`; for the client half, `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/system.files/code-editor`, `@statewalker/ui.view.shadcn`, React.
- The tokens in its `requires`: `L10n`, `Views`, `Workbench`.

## Use

The notes application (`apps/platform-model/apps/notes.ts`) includes it. Another fragment adds an action with `provide(NoteActions, { … })`, as `@statewalker/fragment.notes-export` does; agents call `org_statewalker_notes__add`.

## Test

`tests/contract.test.ts`: the fragment and its api, commands under the fragment, New Note keeps `apps/notes'` key, `Ctrl+Alt+N`. `tests/client.test.tsx` (jsdom): the client half registers `NoteEditor` and the tab, and the editor adds what is written. The notes run in `apps/platform-model/test/notes.test.ts`. `pnpm test`.
