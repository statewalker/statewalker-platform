---
"@statewalker/system.workbench": minor
"@statewalker/core.ui.view-shadcn": minor
---

The workbench knows the project each member works in: that of the file they last brought to the front, or the one they chose since in a view (`WorkbenchApi.projectOf`, `workOn`, and the change `ProjectChosen`). Views of one project follow it. The kit has the icon `pin`.

A notification with a `key` takes the place of the earlier one of that key, and `WorkbenchApi.withdraw` takes it back.
