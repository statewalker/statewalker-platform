---
"@statewalker/devkit.app.node": patch
---

`wrangler dev` no longer ends on the first error thrown in a Worker that holds a compiler or a bundler: the built Worker says itself, on its last line, that it has no source map.
