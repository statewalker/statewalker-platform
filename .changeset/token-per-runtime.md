---
"@statewalker/core.sdk": patch
"@statewalker/core.host": patch
"@statewalker/core.host.node": patch
---

The edge narrows the caller's token to the runtime it calls (`forRuntime`, `@statewalker/core.sdk/access/tokens`), on every route and WebSocket, so what runs in a runtime cannot use its callers' tokens at another. A token sent to `revoke` stays at the edge: the runtime gets the id that revokes it. `authorizeProfileWrite` takes the runtime that writes. A sealed token, which cannot be narrowed, is a 401.
