---
"@statewalker/core.sdk": patch
---

A caller's path rules are asked about every resource URI a call names: with spaces in its path, or its scheme in capitals. A URI with a tab, a line end or another control character in it is refused. So is a scheme with an empty view or two of them (`resource+://`). A URI with a space at either end of its address is refused.
