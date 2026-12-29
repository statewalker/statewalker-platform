---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
---

Fragments installed from git repositories (statewalker-root#966). `core.sdk` has the `Fragments` adapter (`platform`, `installs`, `list`, `install`, `leaving`, `remove`, `block`): what a runtime runs, and one change of it, made with the owner's own token. Each installed fragment keeps where it came from and the version before its last update. `core.sdk/archive` has the version ranges and `resolveReleases`, which chooses the versions that fit together. Development builds of a repository the owner agreed to replace each other without asking, as long as they ask the host for nothing more. An application can be installed into a workspace: a fragment whose definition has `application` (the views it opens, its defaults for other fragments' settings) and whose manifest names its fragments. What came along with a fragment leaves with the last one that needs it. The runtime supervisor starts new code that a view's action asked for once no action runs.
