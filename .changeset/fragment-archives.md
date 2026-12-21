---
"@statewalker/devkit.app-shell.node": minor
---

Fragment archives (statewalker-root#979): `buildFragmentArchive` builds one fragment alone into `fragment.json` plus a module per half (runtime, server, client) with content hashes. Platform modules (`@statewalker/core.*` and fragments' `/api` entries) stay imports that the host's shared-modules map must provide; other libraries are bundled. `buildSharedModules` builds that map with each module's imports, and `modulesFor` gives one code id only the modules it reaches. `buildRepositoryArchives` builds a set of fragments against one map; `pnpm run archives` runs it over `fragments/`.
