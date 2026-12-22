---
"@statewalker/devkit.app.node": patch
---

The browser build sets `nodejs_compat_do_not_populate_process_env` beside `nodejs_compat`, so CellB keeps the Worker's variables out of `process.env`.
