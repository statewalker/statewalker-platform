---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
"@statewalker/system.members": minor
---

Access lists and path rules hold people's keys, not their names.

- A session token carries the public key its user signed in with, as `key:<public key>` beside their teams (`principalOf`, `@statewalker/core.sdk/access/sign-in`).
- `share`, `Members.set` and `setRules` look a name up and keep its key. `Members.list` still gives names. A name nobody has is refused with a 404; the Team view says to send an invite link first.
- **Breaking:** for someone who signed in with a key, an access list entry with their user name gives nothing, and a path rule with it only narrows. On a deployment that moves from the development login to invite links, share each runtime again after people have joined.
- When a name gets a new key, its own runtimes stay with it. What others shared with it has to be shared again.
- `setRules` returns a promise inside a runtime.
