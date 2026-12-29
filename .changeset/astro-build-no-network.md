---
"@statewalker/core.host.workerd": patch
---

A fragment loaded at run time calls the own methods of a dynamic worker's entrypoint through its `ctx.loader`, functions and `Request`s among the arguments, as a fragment of the build does: only `fetch` was forwarded. The Worker an Astro build runs in has no network any more: its host reads the npm registry for it, and nothing else (statewalker-platform#419).
