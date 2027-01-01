---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
---

What the third review of the kitchen sink application found.

- A kind of storage nobody can write in says so (`StorageType.readOnly`, `ProjectFiles.readOnly`). An editor's view with the datum `locked` lets nobody type, and the page tells why.
- `InstanceContext.watch` hears every file under a folder when its URI ends with "/", and tells which file changed.
- `openFile` has `ownTab`: the tab that has the file already, else a new one, for a place to work at (a problem, a failed test).
- A language server made of a command checks a file again with `recheck`. Undo and Redo of a new name take the other files along, and a refused name is no longer said after the next one.
- `plainLine` (`@statewalker/system.files/addresses`) gives a line of Markdown in the words its page shows.
- "Move to…" in the File menu is called "Move This Application…".
