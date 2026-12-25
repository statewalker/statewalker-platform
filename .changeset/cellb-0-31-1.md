---
"@statewalker/core.host.node": minor
"@statewalker/core.host.browser": minor
"@statewalker/devkit.app.node": minor
---

They run on CellB 0.31.1, which closes a host while its objects write with no error, so the platform's patch of CellB 0.30 is gone.

- Data a host kept with CellB 0.30 stays in the storage format it is in and opens as before; CellB logs one warning that this format is deprecated. New data is kept in workerd's format, which an earlier CellB does not read: to go back, restore a copy.
- A Worker's modules see workerd's `import.meta`: before the compatibility date 2026-11-17 it has no `url`.
