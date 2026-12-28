---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
"@statewalker/system.files": minor
---

Any kind of storage is mounted in any folder, configured and connected again by the same commands.

- `StorageTypes` (`@statewalker/system.files/api`): a fragment describes a kind of storage once, with the parameters its form asks for and the storage spec they make. Passwords go to the person's vault; the kind only gets their `vault:` references.
- New commands `ListStorageTypes`, `MountStorage`, `ConfigureMount` and `Reconnect`. The first two forms open as a dialog unless values are given.
- New files backend `memory`, on every host: files kept while the instance that holds them is awake.
- `RuntimeApi.updateMount` also changes a mount's storage (`files`).
- `ServerContext.reopen(spec)` opens a storage anew. `REOPEN_STORAGE` does so for one a page holds.
- A dialog's inputs can be a choice (`select`) or a folder of the computer (`folder`), with a help line, and can be `required`. A form asked again says what was wrong (`problem`).
- Unmounting a storage forgets its secrets in the vault.
