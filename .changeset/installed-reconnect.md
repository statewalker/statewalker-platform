---
"@statewalker/core.host.workerd": patch
"@statewalker/core.host.browser": patch
---

A page stays connected when a fragment is installed: the runtime closes its connections before it starts again on other code, and in a browser tab the worker tells the page that one ended.
