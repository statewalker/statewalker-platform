---
"@statewalker/core.sdk": minor
"@statewalker/core.host.browser": minor
"@statewalker/system.files": minor
"@statewalker/system.explorer": patch
---

A large folder of a slow disk shows its names at once, and the sizes and dates when the disk has told them.

- `ProjectFiles.entries(path)` lists a folder soon, a file's size and date left out where the storage takes long to tell them (`namesFirst`, `@statewalker/core.sdk/files`). The explorer shows it, then lists the folder whole.
- A folder the browser holds gives its entries as they are known, and a page of a listing is answered after 5 s at the latest: a listing that took more than 30 s failed.
- A file somebody asks for goes before the sizes of a listing.
