---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
"@statewalker/system.agents": patch
"@statewalker/system.explorer": patch
"@statewalker/system.s3": patch
---

An application groups its views in places.

- `Application.places` names them, each with a title, an icon and the commands of its views; `describe()` tells them. The page shows one at a time: the open files stay, and each place comes back as it was left. Without `places` nothing changes.
- Views that belong together (`tabs`) share one button and open as tabs.
- S3 Storages, Fragments and Model Usage are pages of the settings, which Ctrl+P finds too; Two File Panes is in the File menu.
