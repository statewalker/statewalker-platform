---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/fragment.office": minor
"@statewalker/fragment.pdf": minor
"@statewalker/fragment.compare": minor
---

An editor's tool may have a value: `EditorTool.value` is a choice, a number or a text, and the page draws it in the toolbox, the "…" menu and the menus. `run` is left out on such a tool. The zoom, the page number, the paragraph's style and the count of changes are tools now, so a bar without room puts the choices in "…" and keeps one row. `Frame`'s `bar` is optional, and `ZoomControl`, `PageControl` and `ThumbnailsToggle` of `@statewalker/fragment.office/frame` are gone.
