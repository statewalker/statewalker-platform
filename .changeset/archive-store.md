---
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.host.node": minor
"@statewalker/devkit.app-shell.node": minor
---

The archive store and repository versions (statewalker-root#980). `ArchiveStoreCell` (one `STORE` object per host) keeps fragment archives by id and content hash, checks each half's hash on upload, and refuses to remove an archive an app runtime has installed, naming the runtimes. The runtime configuration is format 3: a host-written `resolved` section whose set is the runtime's repository version (`describe().repository`). `install` resolves a fragment from the store, `upgradeFragment` moves it to another archive, and `remove` releases it. The runtime answers `archives`, `uploadArchive` and `removeArchive`. A format-2 document migrates forward on wake; `toFormat2` gives the form a previous release reads, while `resolved` is empty. `runtimeWorker` gives `ArchiveStoreDO` (`ARCHIVE_STORE_OBJECT`), the in-process host binds it, and the devkit's workerd host binds what an application's `wrangler.jsonc` binds. `install` is now async.
