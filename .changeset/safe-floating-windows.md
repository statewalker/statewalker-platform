---
"@statewalker/core.shell.browser": patch
"@statewalker/core.sdk": patch
---

Floating windows of the dock behave: they stay under dialogs and menus and inside the page, come back after a reload even when every view floats, and are never where a new view opens. A client half says `embeds: true` for a view that shows an embedded page, which is then not loaded again when its tab is hidden or moved.
