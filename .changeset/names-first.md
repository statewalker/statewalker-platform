---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
---

The files panels show the names first, the rest as there is place for it (statewalker-platform#806).

- `system.explorer`: sizes, dates, types and marks appear as the names leave place for them. File Info (`FileInfo`, in the context menu, in place of Properties) shows everything about a file over the files. File Properties stays in the View menu.
- `system.files`: a status or a mark may be a `detail`: told where all there is to know of a file is, not in a list's row.
- `core.sdk`, `core.host`: the change `SettingChanged`, published when a setting is set, for what keeps something made with it.
- `core.shell.browser`: `useContextMenu` takes a third argument, to do an item in the page.
