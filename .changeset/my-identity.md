---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": patch
---

A member can leave a workspace from View > Team, and Settings > You says who this browser signs in as and signs it out.

- `Members.leave` (`@statewalker/core.sdk`): a member gives up their own access. Refused to the owner, to an agent, and to somebody who is here through a team.
- Signing out deletes this browser's key, the only one that opens the name: it asks first.
- A page whose person has no access any more says so, and offers their own workspace. Before, it said that the server was not answering, and kept trying.
- The local server (`pnpm serve`) closes a page's connections when the runtime ends them, as the deployed host does.
