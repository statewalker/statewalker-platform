---
"@statewalker/core.host.workerd": patch
---

Fragments installed at the same moment on a supervised runtime each get their own result: such changes run one after the other, and a refused one is no longer reported as installed, nor its error given to another call.
