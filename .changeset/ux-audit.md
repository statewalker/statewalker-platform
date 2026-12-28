---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
"@statewalker/system.agents": minor
"@statewalker/system.explorer": minor
"@statewalker/system.files": minor
---

Fixes from an audit of the views in all the applications.

- A dialog, and the settings, show on the page whose command asked, not on every page of everyone. A call with no page asks on every page, as before. Views' data: `onPages` beside `dialog`; `on` in the settings.
- `ShowSettings` takes a `group` to open at. PeerShare and the chat link to theirs.
- The chat says before a message is sent why no agent answers.
- The preview follows projects made and removed. The Problems view also lists the errors of the files open in editors.
- Views opened at the end share one column instead of one each, and the tab on show at a side says its title.
- File panels keep the names in a narrow column. Properties shows its buttons only for something selected. A page of the settings shows the groups that belong to it.
- An editor names its file to a screen reader and no longer repeats its title above the text (`editorHead` of core.sdk's A2UI views).
- Forms of File sync, Search and Sandbox take a path as it is shown (`/notes/docs`; `typedUri` and `shownPath` in core.sdk). A process's fields read as words.
- The text colour of secondary texts has more contrast, and an application without a favicon has one of its accent and its first letter.
