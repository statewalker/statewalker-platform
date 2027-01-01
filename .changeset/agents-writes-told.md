---
"@statewalker/system.files": patch
---

What an agent writes with its own file tools or its shell is announced at once (#996).

- Builds, open views and `system.files/read` see the new file at once. Before, a script that the assistant had just written was "no script" until something else marked the file changed.
- Writes through `ProjectFiles.as(caller)` tell their changes as the caller's. Code that writes through it no longer calls `resource.changed()` itself: a second call would forget who wrote.
