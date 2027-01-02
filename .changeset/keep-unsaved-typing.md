---
"@statewalker/core.host": patch
"@statewalker/core.sdk": patch
"@statewalker/system.files": patch
---

Unsaved typing is no longer lost when its storage can't be opened as the runtime starts again (a locked vault with no page to unlock it, a storage that is away). It is kept until the file opens again: by itself once the storage is there, or when somebody opens the file.
It goes with its file when that moves, and is dropped when the file is deleted (`ViewsApi.moveUnsaved`).
