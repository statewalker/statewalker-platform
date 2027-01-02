---
"@statewalker/system.files": minor
"@statewalker/core.host": patch
"@statewalker/core.host.browser": minor
"@statewalker/core.shell.browser": patch
---

Git works in a folder of the person's computer, where the browser allows no `.git`: the workspace keeps the history.

- `system.files`: the `.git`s made in a picked folder are kept in the workspace and found in their folders by every operation; `ProjectFiles.keepsGit` says so of a Mount, and a runtime's export carries them. Unmounting the folder says that its history stays; one picked by a browser that forgot it is offered the histories whose files it has (`mount-storage`, `configure-mount`).
- `core.host.browser`: `folderHandles.keep(folder)` answers the key a picked folder has, the same when it is picked again.
- `core.host.browser`: a folder of the computer moves whole or not at all. One with a `.git` made by git there lost it in a rename, a move or a deletion to the trash.
- `core.shell.browser`: picking a folder that was picked before keeps its key, so what the workspace keeps about it is found.
