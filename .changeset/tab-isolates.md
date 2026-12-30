---
"@statewalker/core.host.browser": patch
---

In a browser tab, a Worker that a fragment loads runs in a Dedicated Worker of its own (CellB's isolate worker, which `buildWeb` puts beside the host worker as `cellb-isolate.js`): one that never yields can be ended, and stops nothing else. The platform's own loaded code stays in the host's realm, with what it stored (statewalker-platform#820).
