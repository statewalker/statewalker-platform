---
"@statewalker/core.workbench.view-shadcn": patch
"@statewalker/system.explorer": patch
---

Files dragged from the computer (the OS's file explorer) onto a folder of the explorer's tree or a file panel are uploaded there. `useDrop` now accepts a drag of files as well as the page's own entries: it reads each file as base64 and sends them as `files` with the view's `drop` action. A dropped folder is left out. The explorer's `drop` action runs system.files' `Upload` into the folder when it gets `files`, and asks Copy or Move as before when it gets `from`.
