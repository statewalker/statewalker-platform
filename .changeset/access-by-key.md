---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

An access list and a path rule can name a person by their key.

- A session token carries the public key its user signed in with, as `key:<public key>` beside their teams. `principalOf` (`@statewalker/core.sdk/access/sign-in`) writes a key that way, for `share`, `Members.set` and `PathRule.user`.
- Access given to a key ends when the key is replaced. Access given to a name stays with the name, as before.
