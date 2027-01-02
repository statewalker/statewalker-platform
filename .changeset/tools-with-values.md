---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
---

An editor's tool may have a value: `EditorTool.value` is a choice, a number or a text, and the page draws it in the toolbox, the "…" menu and the menus. `run` is left out on such a tool. The zoom, the page number, the paragraph's style and the count of changes are tools now, so a bar without room puts the choices in "…" and keeps one row. `Frame`'s `bar` is optional, and `ZoomControl`, `PageControl` and `ThumbnailsToggle` of `@statewalker/fragment.office/frame` are gone.

Tools `atSelection` stand beside what is selected, which an editor tells with `context.selection`: in a text behind a handle in the margin before the paragraph (a click, or Alt+F10), on a canvas beside the shape. The Word and the Markdown editor have the handle; the rich text editor's own opens the marks too, and its bar over selected words is gone.
