# @statewalker/fragment.notes-export

The fragment `org.statewalker.notes-export`: an Export action on the notes view, every export kept with the version that made it, and an Exports view (statewalker/statewalker-root#831, N4).

## Provides

- An action of `org.statewalker.notes`' actions point (`NoteActions`): Export.
- Commands `org.statewalker.notes-export/export` and `/list` (exposed to agents and MCP), `/show` (opens the Exports view; in the View menu).
- The view type `org.statewalker.notes-export/exports`.
- A server half that keeps the exports in the fragment's own instance; they stay when the fragment is removed.
- A client half (`client/client.ts`): the Exports view's tab for the page, titled by the view object in the interface language, with its icon.

## Requires

- `Notes` and `NoteActions` from `@statewalker/fragment.notes/api`.
- `L10n` from `@statewalker/system.l10n/api`, and the runtime's `Views`.

## Use

It is not in the notes application's baseline: a runtime installs it while running, from the catalog. Agents call `org_statewalker_notes-export__export`.

## Test

`tests/contract.test.ts` checks its contributions; the install, export and removal run in `apps/platform-model/test/notes-export.test.ts`. `pnpm test`.
