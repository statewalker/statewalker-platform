# @statewalker/system.files

The fragment `system.files`, split out of `apps/platform-model`. PROTOTYPE fragment: files. The storage behind resources, and every operation on files. Its instance opens the project's FilesApi (the backend the project declares, src/storage/files-backends.ts: sqlite, node, opfs, local) and serves it as webrun-files-rpc; its

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S10).
