---
"@statewalker/devkit.app.node": patch
---

The page's server answers the origins untrusted code runs on (`sbx-<id>.localhost`) with files only, under a policy that allows no network, frames or workers: the API, the login and the runtimes' connections are not there.
