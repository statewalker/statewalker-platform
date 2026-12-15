---
"@statewalker/files.view.react": minor
---

Touch screens (statewalker/statewalker-root#635): in `FilesTree` and `FilePanel` a tap on a file opens it (and a tap on a folder of the panel enters it), a long press selects its row and calls `onContextMenu` before a host's context menu opens (`LONG_PRESS_MS`, `rowTouch`), and rows, headers and the breadcrumb are 44 px tall on a coarse pointer. A narrow `FilePanel` (under 28rem) shows the name and size columns only.
