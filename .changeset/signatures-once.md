---
"@statewalker/core.sdk": patch
"@statewalker/devkit.app.node": minor
---

Many sessions at once on one server.

- `core.sdk`: a token's signature is checked once and remembered (the last 1000 tokens), not on every call at the edge and in the runtime. Its expiry, its revocation and its rights are still checked on each call. `verifyToken` answers `isRevoked(ids)` in place of the `verified` token. With 100 sessions at once, a server on CellB answers more than twice as fast.
- `devkit.app.node`: a scenario's `connect(runtime, kind, token)` takes a session token, so it connects as any member and not only as the runtime's owner.
