---
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
---

A page shows its application's name and a turning ring from its first bytes, in its own HTML (`[data-opening]` in `web/index.html`, apps/template has it), until the application is drawn, and says when it takes long or could not be loaded. The fragments' client halves are loaded at once instead of one after the other, and the page server lets the browser keep the build: chunks for good, any other file while it is the same.
