---
"@statewalker/core.sdk": minor
"@statewalker/core.host": patch
"@statewalker/system.files": patch
"@statewalker/system.explorer": patch
---

A click in the explorer shows at once, and waits for no storage.

- The page marks the clicked row (or the next one, with the arrow keys) before the runtime confirms it, and the selection is no longer part of the rows: a click sends its selection alone.
- A folder whose storage is slow to list shows "Loading…", or its entries as last read, and the rest of the explorer answers meanwhile.
- A file of up to 128 KB comes with the answer to its opening: one call instead of three (`readsAhead`, `quickReads`, `@statewalker/core.sdk/files`).
- Opening a file reads its text while its editor is found.
