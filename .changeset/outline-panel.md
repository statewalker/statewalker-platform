---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
"@statewalker/system.workbench": minor
---

An Outline panel (View > Outline), on the right, for every editor: the headings, declarations, keys, rules or elements of the document worked in, as it is typed. It marks where the cursor is, and choosing an entry goes there.

- `InstanceContext.outline(outline)` (`@statewalker/core.sdk/client`): an editor or a viewer gives the page its outline (`DocumentOutline`: entries, the active one, `go`). `headingEntries` nests a list of headings.
- `createCodeEditor`'s `outline` option (`@statewalker/system.files/code-editor`) reads it from the text's syntax: Markdown, JavaScript, TypeScript, JSON, CSS, HTML and XML.
- An editor opened in a tab behind another now gets its language's colours.
