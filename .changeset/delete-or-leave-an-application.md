---
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
---

The menu of a person's applications deletes one (to restore it later, or for good) and lets a member leave. `removeRuntime({ forGood: true })` deletes at once, `leaveRuntime` ends the caller's own access, and pages that show a deleted application are told.
