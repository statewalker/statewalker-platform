---
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/core.shell.browser": patch
"@statewalker/system.explorer": patch
"@statewalker/system.files": patch
"@statewalker/system.jobs": patch
"@statewalker/system.s3": patch
---

The parts of a panel are drawn without frames, as development environments draw them: `Section` (a title with its actions, its content, a thin line from the part before) in place of cards, and editors that reach their panel's edges. A view asks for that with the class `sw-flush`.
