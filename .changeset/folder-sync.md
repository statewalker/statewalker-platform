---
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/core.ui.view-shadcn": minor
---

Two folders kept the same, on any storages (`@statewalker/fragment.folder-sync`).

- Synchronize With… in a folder's menu pairs it with a folder of any storage. Changes are copied both ways as they are made, and both folders are checked whole every 15 minutes (a setting).
- A file changed in both folders is left as it is until a person chooses a version. Many files deleted at once wait for a yes.
- Both folders have an icon in the explorer that opens a box with the other folder's path. A run shows its progress, and the Synchronized Folders view lists every pair.
- The engine alone, `openSync` of `./engine`, works on any three `FilesApi`.
- `system.files`: `FileMarks`, a kind of file information for lasting properties of a file (an icon, lines, buttons), answered by `info` as `marks`. The explorer draws them in its rows and in File Properties.
- `core.ui.view-shadcn`: `Popover`, and the icon `arrow-left-right`.
