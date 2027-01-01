---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.node": minor
"@statewalker/core.host.workerd": patch
"@statewalker/devkit.app.node": patch
---

A runtime says what it is made of (`parts`: its objects, keyed instances, Workflow instances, versions, storages and size), and a host whether it can take it (`canTake`: yes, or every reason why not). A host entry names its free space with `registerHostRoom`.
