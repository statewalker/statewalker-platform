---
"@statewalker/system.workbench": minor
"@statewalker/system.agents": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/core.host": minor
"@statewalker/system.jobs": patch
"@statewalker/system.s3": patch
---

The fragments of an application follow the same rules.

- `offerUndo(ctx, said, command, args)` of `@statewalker/system.workbench/undo` tells a member what they removed, with a button that brings it back.
- A fragment tells the search and the list of Ctrl+P about what it keeps that is no file with the adapter `Findable`; `FindThings` asks them all. Ctrl+P finds files too.
- `missingModel`, `modelMoves` and `noModel` of `@statewalker/system.agents/no-model`, and the page's `MissingNote`, say in one way that no model answers, with the button that mends it. A declared error's data may hold `actions`, which its notification shows as buttons.
- An action offered on files names the `group` of the menu it stands in: `FileAction.group` is required in TypeScript.
- A dialog's main button says what it does: Create, Rename, Open as Project.
- A key pressed right after a click acts on what was clicked.
- New icons, among them `activity`, `folder-sync`, `gauge`, `package`, `plug` and `rocket`.
- `serverInstance` of `@statewalker/core.host/testing` keeps the alarm a server part sets (`alarm()`).
