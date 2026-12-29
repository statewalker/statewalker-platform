---
"@statewalker/devkit.app.node": minor
"@statewalker/core.host.node": minor
"@statewalker/core.host": minor
---

`@statewalker/devkit.app.node/vitest` gives `fragmentConfig(import.meta.url, { workerd: true })`: a fragment's test files run on Node, inside workerd, and on the fragment's built archive (statewalker-root#1103). `@statewalker/core.host.node/testing` gains `upgradeKeeps`, which fails when an upgrade loses a fragment's data, and `testHost`, the project a test runs in.
