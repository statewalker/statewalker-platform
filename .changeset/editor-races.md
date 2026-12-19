---
"@statewalker/core.kernel": patch
"@statewalker/system.files": patch
"@statewalker/fragment.typescript": patch
"@statewalker/fragment.markdown": patch
---

Editor text is no longer lost silently (statewalker-root#906). `draftText` keeps typing not yet sent over a remote text, sending it at once. When a file changes elsewhere while an editor's typing is unsaved, autosave stops and the text, TypeScript and Markdown editors show a conflict with "Keep mine" and "Take theirs" (`editorConflict()` in `@statewalker/core.kernel/a2ui`).
