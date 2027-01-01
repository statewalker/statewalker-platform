---
"@statewalker/core.host": minor
"@statewalker/core.host.node": minor
"@statewalker/core.host.browser": minor
"@statewalker/core.host.workerd": patch
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": minor
---

An application that runs in a browser tab moves to a server while it runs: File > Move to… stops it in the tab and opens it on the server, with its files, its search and its jobs half done. It goes on there when the browser is closed. The server's keeper says who may bring applications (`AUTH_ARRIVALS` in `settings.env`), and nobody may until then.
