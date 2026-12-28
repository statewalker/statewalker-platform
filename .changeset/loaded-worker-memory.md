---
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app.node": minor
---

Each Worker that the Worker Loader loads has a memory limit on workerd, 512 MiB by default (`LOADED_WORKER_MEMORY_MB`), so one fragment that uses too much memory ends alone and not the whole process. `workerdConfig` takes another one as `loader: { memoryMb }` (0: none), and the devkit reads it from `limits.memory_mb` of the application's `worker_loaders`, as CellB 0.32 does. It needs workerd 1.20261217 or later.
