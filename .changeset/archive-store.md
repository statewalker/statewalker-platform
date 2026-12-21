---
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.host.node": minor
"@statewalker/devkit.app-shell.node": minor
---

The archive store and repository versions (statewalker-root#980). `ArchiveStoreCell` (one `STORE` object per host) keeps fragment archives by id and content hash, checks each half's hash on upload, and refuses to remove an archive an app runtime has installed, naming the runtimes. The runtime configuration gains a host-written `resolved` section, an optional field of format 2 (the previous release ignores it), whose set is the runtime's repository version (`describe().repository`). The store has a scope per owner until the publish policy is decided. `install` resolves a fragment from the store, `upgradeFragment` moves it to another archive, and `remove` releases it. The runtime answers `archives`, `uploadArchive` and `removeArchive`. `runtimeWorker` gives `ArchiveStoreDO` (`ARCHIVE_STORE_OBJECT`), the in-process host binds it, and the devkit's workerd host binds what an application's `wrangler.jsonc` binds. `install` is now async.
