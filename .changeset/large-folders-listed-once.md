---
"@statewalker/core.sdk": minor
"@statewalker/core.host": patch
"@statewalker/core.host.browser": minor
"@statewalker/core.shell.browser": patch
"@statewalker/system.files": patch
"@statewalker/system.explorer": patch
"@statewalker/system.l10n": patch
---

Folders with thousands of files open in about a second, and clicks no longer wait for them.

- A storage's listing goes in pages of up to 2 000 entries, and the folder is read once for all of them (`pagedList`, `@statewalker/core.sdk/files`).
- A folder kept by the browser asks for its files' sizes and dates 64 at a time (`DirectoryFiles`, `@statewalker/core.host.browser`).
- The explorer, its breadcrumb and the file panels list a folder again only after a change in it, not after any change in the workspace.
- `Resource.memo` no longer keeps a promise that failed: a file read while its storage was away opens once the storage is back.
