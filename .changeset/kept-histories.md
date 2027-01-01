---
"@statewalker/core.host": patch
"@statewalker/core.host.browser": minor
"@statewalker/core.shell.browser": patch
---

Git works in a folder of the person's computer, where the browser allows no `.git`: the workspace keeps the history.

- `core.host.browser`: `folderHandles.keep(folder)` answers the key a picked folder has, the same when it is picked again.
- `core.shell.browser`: picking a folder that was picked before keeps its key, so what the workspace keeps about it is found.
