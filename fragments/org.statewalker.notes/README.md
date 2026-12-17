# @statewalker/fragment.notes

The fragment `org.statewalker.notes`: quick notes, the first step of statewalker-platform's old
`apps/notes` demo rebuilt on the platform (statewalker/statewalker-root#831, N1).

- **Data:** the notes live in the fragment's own instance (`server.ts`, one per app runtime), so
  they survive its sleep.
- **Commands** (`api.ts`): `list` and `add` and `remove` (agents and MCP), `new-note` (asks the
  text in a dialog when absent, then a notification), `copy` and `show` (the notes view).
- **The view** (`views.ts`): one object per runtime; it lists the notes as the settings say
  (`sort`: as added or alphabetical; `copyButtons`), and every change reloads it.
- **Texts:** English inline, French in the sidecar `org.statewalker.notes.l10n-fr`.

The notes application (`apps/platform-model/apps/notes.ts`) includes it; `apps/platform-model/test/notes.test.ts` tests it there.
