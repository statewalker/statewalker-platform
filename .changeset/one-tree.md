---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.workbench": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/system.s3": minor
---

The explorer shows one tree of folders, and a storage is mounted, configured and connected again from any folder of it.

- Storages stand in the tree at their mount points, also inside each other's folders. File panels go up to the top of the tree.
- Every folder has a Mount button that lists the kinds of storage. Every storage has Reconnect and Configure, also where it says why it does not answer.
- Settings › Files › Mounts lists the storages with the same buttons and forms. The S3 page left the settings, as its form is there.
- An S3 bucket is a kind of storage (`s3`): `AddConnection` and `EditConnection` ask with the common form.
- File › Storage › Mount Storage… replaces Mount a Local Folder…, Mount Browser Storage, Add S3 Storage… and Grant Folder Access Again.
- A menu item's `page` can be `reconnect`: the page asks for access to a picked folder before the command runs.
- `MountStorage` takes the mount's own `name`, and `ask` to show the form filled with the given values.
- The page's kit draws the icon `memory-stick`.
