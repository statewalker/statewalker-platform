---
"@statewalker/core.host": patch
---

Erasing a fragment's data also erases tables that refer to each other with foreign keys, and tables whose triggers refuse a deletion.
