---
"@statewalker/core.shell.browser": patch
"@statewalker/system.explorer": patch
"@statewalker/system.jobs": patch
"@statewalker/system.workbench": minor
---

Showing a view that is already open behind another tab brings it to the front, on the page that asked for it alone: from the menus, their keys, the status and activity bars, a notification's button and the explorer's context menu. `Workbench.focus(surfaceId, { user, page })` brings a view to the front on one page of one member, and `Workbench.focusOutput` does it for a command's output.
