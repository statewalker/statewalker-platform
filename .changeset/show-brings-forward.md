---
"@statewalker/core.shell.browser": patch
"@statewalker/system.explorer": patch
"@statewalker/system.jobs": patch
"@statewalker/system.workbench": minor
---

Showing a view that is already open behind another tab brings it to the front: from the menus, their keys, the status and activity bars, a notification's button, the explorer's context menu and the Jobs list. Only the page that asked moves, except for the commands that already brought their view forward on every page (opening an editor, a chat or a process view). `Workbench.focus(surfaceId, { user, page })` brings a view to the front on one page of one member, and `Workbench.focusOutput` does it for a command's output.
