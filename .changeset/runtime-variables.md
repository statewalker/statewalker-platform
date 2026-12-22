---
"@statewalker/core.host.workerd": patch
---

`runtimeSupervisor` passes only the text variables the runtime reads (`AUTH_PUBLIC_KEY`, `RUNTIME_REMOVAL_DAYS`) to the Worker it loads, which also runs the runtime halves of installed fragments.
