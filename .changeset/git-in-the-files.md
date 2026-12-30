---
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
---

The files panels show what a version control knows of the files (statewalker-platform#806).

- `system.files`: a status may have a `sign` (one to three characters shown instead of its word) and a `tone` (`added`, `modified`, `conflict`, `ignored`), a mark a `text` beside its icon (`ok`: green), and an offered action a `submenu`.
- `system.files`: `FileBaseline` and the command `system.files/baseline` give a file's base version; `createCodeEditor` takes a `baseline` (`baselineOf`) and marks the added, changed and removed lines, and `rebase()` asks for it again. `./baseline` has what an editor's view type needs for that.
- `system.explorer`: the names take the tone's colour, and a row shows the sign and the mark's text.
- `core.shell.browser`: an offered context menu item may be under a submenu. `usePanelTools` gives the page the tools of a panel at the side: the toolbox and the menu bar show them while it is in front, then the document's again.
- `core.ui.view-shadcn`: icons `git-merge`, `git-commit`, `eye-off`, `plus`, `minus` and `history`.
