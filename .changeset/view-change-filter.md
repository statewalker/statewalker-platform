---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/fragment.fsm-process": patch
---

A view type's typed change can name the open objects it reloads (statewalker-platform#554): `on` takes `changeWhen(Token, (payload, params) => boolean)` beside a plain token, and the hub reloads only the objects whose filter accepts the change's payload and their params (`reloadsOn`, `ViewChange`, `ChangeFilter` in `@statewalker/core.kernel/views`). The FSM process fragment announces `RunsChanged` with the run each act moved, and its debugger's panels reload only for their own run's acts: a Cancel no longer reloads every open debugger, so its cost stays flat as open debuggers grow. Its alarm announces only the runs a timer moved.
