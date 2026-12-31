---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

`MountDeclaration.ofRuntime`: a mount whose files a fragment of the runtime keeps (a deployment) is the runtime's own: in its export, not in the owner's profile, whatever its backend. Only the runtime's own work mounts one.

`Access.hides(uri, folder)`: a rule that hides `uri` from someone does not count where another rule hides all of `folder` from them.
