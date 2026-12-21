---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.host.node": minor
---

Keyed fragment instances (statewalker-root#954): a fragment reaches further instances of itself, `<app runtime>/<fragment id>:<key>`, from its runtime half (`f.instance(key).server`) and its server methods (`ctx.instances`: `main`, `get`, `keys`, `delete`; `ctx.key`). Each keeps its own storage and alarm; the main instance registers every key, and its purge, the runtime's removal, export and import walk them. `ServerContext.instances` is new and required, so a hand-made context in a test needs it.
