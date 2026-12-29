---
"@statewalker/core.sdk": patch
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/system.workbench": patch
---

Files and folders dragged from the computer onto the explorer or a file panel are uploaded there, and dragging a selected row takes the whole selection.

- `core.shell.browser`: `useDrop` takes files of the computer with `onFiles`; `droppedFiles` reads a drop with its folders. A page refuses such files where no view takes them, so the browser no longer opens one in its place.
- `system.files`: `Upload` takes files in folders (`photos/a.jpg`), empty `folders` and `onClash`. Uploading onto a name that is taken now asks whether to replace it, keep both or skip it, where it was written over before; without a page and without `onClash` it is refused (`unavailable`). `PlaceFiles` settles the names of files before they are sent.
- A file whose name holds `#`, `?` or `%` opens, copies and moves under its whole name: `list`, the tree and the file commands give its address escaped.
