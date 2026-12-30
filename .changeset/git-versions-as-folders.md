---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
---

A version of a git repository opens as a read-only folder beside the repository's own.

- `org.statewalker.git/open-version` mounts a commit, a branch or a tag next to the project (`doc-ab34eh1` beside `doc`), read from git's objects without a copy; `close-version` takes it away, and one unused for a day goes by itself. An opened commit in the Git panel has the button, and its history lists older commits on request.
- A mount may show folders of other mounts (`shows`): read-only, readable by those who may read these folders, in no profile and no export. `workspace.storages()` lists the mounts without them.
- A kind of storage may serve its files itself (`StorageType.open`).
