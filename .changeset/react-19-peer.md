---
"@statewalker/core.shell.browser": patch
"@statewalker/core.ui.view-shadcn": patch
"@statewalker/system.explorer": patch
"@statewalker/system.jobs": patch
---

The peer range of `react` and `react-dom` is `^19.0.0`, which these packages need. It said `>=18`, but an install with React 18 failed.
