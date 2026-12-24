---
"@statewalker/core.sdk": patch
---

A caller's path rules are asked about every resource URI a call names, as the workspace opens it: with spaces or control characters in its path, or its scheme in capitals. A name keeps those characters. A scheme with an empty view or two of them (`resource+://`) opens nothing.
