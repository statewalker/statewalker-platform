---
"@statewalker/devkit.app.node": patch
---

A server that a scenario starts gets a port the system does not hand out by itself. `wrangler dev` could be given that very port for one of its own listeners, and the run failed with "Address already in use".
