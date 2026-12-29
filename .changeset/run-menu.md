---
"@statewalker/system.workbench": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.sdk": minor
"@statewalker/core.ui.view-shadcn": minor
---

A Run menu, and editors' tools in the status bar.

- Commands and tools go into the menu `run`; its keys work while a person types in an editor.
- An `EditorTool` with `menu: "statusbar"` shows in the page's status bar, and a tool's label may have values (`[key, english, params]`).
- `context.open` (`@statewalker/core.sdk/client`) takes a `place`: another file opens at its line.
- Icons `smartphone` and `hammer`.
