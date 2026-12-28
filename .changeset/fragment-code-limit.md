---
"@statewalker/core.host": minor
"@statewalker/devkit.app.node": minor
"@statewalker/core.host.workerd": patch
---

A fragment's code for Workers has a limit (statewalker-root#1119): 1 MB for its runtime half, which runs in the application's own object (`RUNTIME_CODE_LIMIT`), and 16 MB for its server half, a Worker of its own (`SERVER_CODE_LIMIT`), uncompressed. `buildFragmentArchive` fails over it and the archive store refuses the upload, each saying what to do. The archive store keeps an archive's code in several rows, so that a large half fits, and gives the halves asked for alone (`get`). Archives are now minified, with class names kept.
