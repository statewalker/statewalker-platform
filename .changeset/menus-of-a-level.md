---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
---

The menus leave out what the person may not run (statewalker-platform#651): the menu bar, Ctrl+P, the keys, the status and activity bars, and the explorer's toolbar and context menus. `Registry.menus()` gives each item the `access` its command asks for, a member's own workbench view carries their `level`, and `levelCovers` (core.sdk/access) compares the two. Somebody who only reads can now run the reading commands from the menus, which refused every action of theirs. A client half that draws menu items uses `useAllowed` and `runCommand` (core.shell.browser).
