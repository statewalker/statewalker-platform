---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

`ServerContext` no longer carries the raw `kv` (statewalker-root#1027): a server part keeps its values in its declared `state` (`defineServer(methods, { state })`), and its tables in `ctx.storage`. Every fragment moved; their keys and stored values are unchanged.
