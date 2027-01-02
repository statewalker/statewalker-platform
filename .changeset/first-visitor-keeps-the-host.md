---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": minor
---

A new server is set up on its page: its first visitor takes a name and a passkey and becomes its keeper (`AUTH_SETUP`, which `init` writes). Keepers see the people of the server in Settings > People, invite them, give a new link to somebody who lost their key, and block. `invite --keeper` names a keeper on a server that has people
