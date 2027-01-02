---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.node": minor
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app.node": minor
---

Every host has a store for files too big for a fragment's instance (R2, or workerd's and CellB's own): a fragment that declares `bindings: { bigFiles: true }` reaches its files as `ctx.bigFiles` and `this.env.bigFiles`. `@statewalker/core.sdk/big-files` has a Workflow that downloads a file of the web into it, part by part, and goes on after a broken connection or a restart.

A job whose step fails at once and is tried again hears before each try that it was cancelled, not only once the tries are used up.
