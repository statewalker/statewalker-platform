---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.explorer": minor
"@statewalker/system.workbench": minor
---

Fragments contribute help.

- `HelpSource` (`@statewalker/system.workbench/api`): any number of fragments provide it on the workspace, each giving pages, groups of the contents and terms with synonyms, translated by the fragment's own messages under `help.*`. An application shows them with the `system.help` fragment.
- The menu bar's Help menu has a declared group, `help`.
- A menu item's `page: "view"` passes the id of the view in front to its command, and its key works while typing.
- The explorer contributes its pages. The icon `circle-help` is new.
- A floating window that shows no file no longer takes the toolbox, the document's menus and the Outline from the document beside it.
