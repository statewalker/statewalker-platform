---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/core.workbench.view-shadcn": patch
---

The hub's view tabs and typed changes (statewalker-root#1007, ADR fragment-declaration-api, points 5 and 12). `ViewType` carries `title`, `icon` and `on`; the hub sends each surface its type's title (as its `load` translated it) and icon in its data model at `/surface` (`SurfaceTab`), and the page names a tab no client half describes from it, so an A2UI-only fragment needs no client half. Typed changes go out on the workspace (`Workspace.publish`, `onPublish`), from an adapter's `publish` or a server part's `ctx.emit(changed(Token, payload))`; the runtime holds one subscription per workspace and the hub reloads each open object whose type declares the change once per turn, however many came (`RuntimeViews.changed`). `reloadOn` is deprecated.
