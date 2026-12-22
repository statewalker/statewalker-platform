---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
---

A view type's typed change can name the open objects it reloads (statewalker-platform#554): `on` takes `changeWhen(Token, (payload, params) => boolean)` beside a plain token, and the hub reloads only the objects whose filter accepts the change's payload and their params (`reloadsOn`, `ViewChange`, `ChangeFilter` in `@statewalker/core.kernel/views`).
