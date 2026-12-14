# @statewalker/core.runtime-storage

The app runtime's storage ports: the JSON key-value store every cell keeps in its Durable Object's SQLite, the registry of FilesApi backends per host, and the storages a page holds (OPFS, picked folders) served to the runtime over FilesRpc.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S5).
