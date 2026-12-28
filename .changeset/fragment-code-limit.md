---
"@statewalker/core.host": minor
"@statewalker/devkit.app.node": minor
---

A fragment has at most 4.5 MB of code for the Workers that load it (statewalker-root#977): its runtime and server halves together, uncompressed (`WORKER_CODE_LIMIT`). `buildFragmentArchive` fails over it and the archive store refuses the upload, both saying to split the fragment. Archives are now minified, with class names kept.
