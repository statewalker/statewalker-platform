---
"@statewalker/core.shell.browser": minor
"@statewalker/core.sdk": minor
"@statewalker/core.ui.view-shadcn": patch
---

The page has a dialog to find one thing by typing. Ctrl+P (Cmd+P) lists the commands of the menu bar with their keys (View > Find a Command…), and a client half shows its own list with `openPicker`. A page item (`renderer.pageItems`) takes a `key`, which works while typing too, unless the editor typed in uses it itself. `recentFiles()` answers the files last opened on the page. The kit's `CommandDialog` takes `shouldFilter`.
