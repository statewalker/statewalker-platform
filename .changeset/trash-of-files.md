---
"@statewalker/system.files": minor
"@statewalker/system.explorer": minor
"@statewalker/system.workbench": minor
"@statewalker/system.agents": patch
---

A deleted file goes to the trash of its storage and comes back with Undo, or from the new Trash view, for 30 days. `Delete` of `@statewalker/system.files` no longer asks unless "Confirm delete" is turned on, now off by default; its answer names what went there in `trashed`. New commands: `DeleteForGood`, `ListTrash`, `RestoreFromTrash`, `EmptyTrash` and `ShowTrash`. `ProjectFiles` leaves the trash (`.statewalker-trash`) out of its listings. `@statewalker/system.workbench/undo` has `confirmed`, the question before something that can't come back; `ClearProviderKey` of `@statewalker/system.agents` asks it.
