---
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": patch
---

Fragments tell the explorer what they know about files, by providing `FileProgress`, `FileStatus`, `FileFields`, `FilePreview` and `FileActions` of `@statewalker/system.files/api`. The tree and the panels show a badge and a progress bar, File Properties shows everything, and the context menu adds the actions offered on the selection. The commands `system.files/info` and `system.files/actions-for` give the same to a page or an agent, as the caller. `useContextMenu` takes the items to ask for when its menu opens.
