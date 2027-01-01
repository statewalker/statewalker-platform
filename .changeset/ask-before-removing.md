---
"@statewalker/system.workbench": minor
---

Every command that removes something asks first, and still offers Undo after it where the thing can come back (#902). `confirmed` of `@statewalker/system.workbench/undo` takes `undo: true`, which says so in the question, and fails with `nobody-to-ask` where no page is there to ask on. The commands take `confirm: false` for a caller who asked already.
