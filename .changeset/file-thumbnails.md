---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.explorer": minor
"@statewalker/system.files": patch
---

A file panel shows its files as thumbnails: "Thumbnails" in its "…" menu. A client half draws small pictures of the files of a MIME type a browser has no image of with `renderer.thumbnail(mime, draw)`; `pageThumbnails` of `@statewalker/core.shell.browser` finds them.
