---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
---

Two people who type in one file lose nothing (at the very same place, their letters may mix).

- A view type names the fields several people write in place in `texts`: a write over a text someone else changed since is refused `stale`.
- `draftText` puts both changes together and writes again; `sent` runs a Save once all that was typed is taken. `mergeTexts` and `textEdits` are new.
- Undo in the text editors takes back one's own typing alone.
