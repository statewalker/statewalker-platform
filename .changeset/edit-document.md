---
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
"@statewalker/core.shell.browser": minor
---

`EditDocument` and `NewDocument` change and make files that are no text, for people, agents and MCP. The fragment that knows a format gives a `DocumentEditor` for it, on a file's bytes.

A fragment tells what a call of its command would change with a `CallPreview`, and the approval of an agent's call shows it: a dialog may have `changes`, lines before and after.
