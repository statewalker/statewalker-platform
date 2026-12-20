---
"@statewalker/core.app-runtime": minor
---

`core.access` and `core.edge` merged into `core.app-runtime` before the first publish (statewalker-root#948, ADR packaging-and-first-publish 4): tokens and the authorizer are now `@statewalker/core.app-runtime/access`, the edge `@statewalker/core.app-runtime/edge`, and a Worker host's proven peer `@statewalker/core.app-runtime/edge/peer`. The exports are unchanged. `tests/layering.test.ts` keeps the layering the package boundaries kept: `./access` imports only `@statewalker/webrun-biscuit`, `./edge` imports `./access` and the main entry only, and nothing else in the package imports `./edge`.
