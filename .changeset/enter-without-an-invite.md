---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": minor
---

A server may let people in without an invite (`AUTH_OPEN`): whoever opens its page presses Start, the browser makes a key, and the host gives it a name. Until a keeper trusts such a visitor in Settings > People, no code that people write or choose runs for them on the host. A fragment that loads only the code it ships declares `bindings: { loader: "own" }`, which runs for everybody

Folders of the server's own machine open in applications of its keepers only. Anybody else's that were mounted before no longer open: make that person a keeper, or mount the folder in an application of a keeper and share it. On a server with `STATEWALKER_SCRIPTS=off`, tests, Astro sites and fragments of projects no longer run or build either, as scripts already did not.
