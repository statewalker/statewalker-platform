---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.agents": minor
"@statewalker/system.explorer": minor
"@statewalker/system.files": minor
"@statewalker/system.s3": minor
"@statewalker/system.workbench": minor
---

What people met as they carried out the use cases (`docs/use-cases.md`) in the kitchen sink application.

- Each member has a main explorer and File Properties of their own: `isMainExplorer`, `isExplorerId` and `isProperties` tell their views, whose ids are `explorer` and `properties` for the owner, `explorer:<name>` and `properties:<name>` for another member. `AccessApi.who` answers the caller's user and level.
- Somebody who only reads opens files and folders, in editors that say so (`InstanceContext.reading`). Once they may write, their page starts again, so that nothing they type is refused.
- `Workbench.onActive` tells whose page brought a view to the front.
- The model's key is set in Settings beside the model; `configured` says whether both are there, `needs` which is missing. A setting with `scope: "user"` is offered for its user alone.
- Deleting several files goes on after one that fails and answers it in `failed`. A fragment that provides `FileDeletes` has the question say which other files go too.
- Edit's Cut, Copy, Paste and Delete act on the text while one is edited.
- An application built for a supervised host has its storage backends: `buildRuntimeRelease({ setup })`. S3 says `no-s3` where a host has none.
- A refused argument is named as it was written, with its slashes.
