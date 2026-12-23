---
"@statewalker/devkit.app.node": minor
---

The page's build writes the workers and the WebAssembly modules a bundled package names by `new URL("…", import.meta.url)` beside its chunks, and points the package's URLs at them. A client half may now import such a package directly; `vendor` stays for files a page loads by a path of its own.
