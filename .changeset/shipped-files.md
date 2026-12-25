---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.node": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.host.browser": minor
"@statewalker/devkit.app.node": minor
---

An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.
