---
"@statewalker/core.host": patch
"@statewalker/core.shell.browser": patch
"@statewalker/devkit.app.node": patch
"@statewalker/system.explorer": patch
"@statewalker/system.files": patch
---

A large upload no longer ends the server: files over 8 MB travel as bytes to the content route, one
of more than 100 MB is refused by name while the others arrive, and the edge answers 413 to a body
over 32 MB of JSON or 100 MB of bytes.
