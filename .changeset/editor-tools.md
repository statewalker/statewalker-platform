---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
---

A toolbox, menus and shortcuts that follow the document worked in. They come with its editor and go with it; Undo and Redo stay in the Edit menu, greyed when there is nothing to undo.

- `InstanceContext.tools(tools)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its tools (`EditorTool`). A React component uses `useDocument` and `ToolControls` (`@statewalker/core.shell.browser`).
- `createCodeEditor`'s `tools` and `more` options (`@statewalker/system.files/code-editor`): Undo, Redo, Find and Save, and an editor's own.
- A key pressed in a document no longer runs the Edit menu's shortcut for the file selected in the explorer: Delete on a spreadsheet's cell asked to delete the file.
- Icons `undo-2`, `redo-2`, `bold`, `italic` and `code`.
