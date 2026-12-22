---
"@statewalker/core.host.workerd": patch
---

`runtimeSupervisor` passes only the text variables the runtime reads (`AUTH_PUBLIC_KEY`, `RUNTIME_REMOVAL_DAYS`) to the Worker it loads, which also runs the runtime halves of installed fragments.

The configuration of a CellB host needs the compatibility flag `nodejs_compat_do_not_populate_process_env` beside `nodejs_compat`, or loaded code reads the Worker's variables from `process.env`.
