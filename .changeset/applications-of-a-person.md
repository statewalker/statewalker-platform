---
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.files": patch
"@statewalker/system.workbench": minor
---

Each application has an ID and a name. The host lists those a person may open (`GET /applications`), the page writes the ID into its address (`#app=<id>`) and opens from it, and a menu beside the brand switches between them, makes another and renames one.
