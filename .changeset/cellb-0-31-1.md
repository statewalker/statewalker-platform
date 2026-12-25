---
"@statewalker/core.host.node": minor
"@statewalker/core.host.browser": minor
"@statewalker/devkit.app.node": minor
---

They run on CellB 0.31.1, which closes a host while its objects write with no error, so the platform's patch of CellB 0.30 is gone.

- Data a host kept with CellB 0.30 opens as before and stays in its storage format; CellB logs one warning that this format is deprecated. New data is kept in workerd's format.
- There is no way back in place: CellB 0.30 fails on data that 0.31 opened once. Keep a copy of a server's data before updating it.
- A Worker's modules see workerd's `import.meta`: before the compatibility date 2026-11-17 it has no `url`.
- An application's own server, and the browser host, reach models and services on this machine and its network, as before: CellB 0.31 allows public addresses only by default.
- A Worker in a browser finds the origin's private file system through `core.host.browser`: its `navigator` is workerd's now, which has no `storage`.
