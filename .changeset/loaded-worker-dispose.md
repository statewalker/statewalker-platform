---
"@statewalker/core.sdk": patch
"@statewalker/core.host.workerd": patch
---

A fragment installed at run time can end a Worker it loaded, as a fragment of the build can: its `ctx.loader` handle has `dispose()` where the host's has it (CellB), and lacks it where the host ends none (workerd, Cloudflare). Before, a Worker in an endless loop went on for good, and its id stayed stuck (statewalker-platform#819). `WorkerLoader`'s type says so.
