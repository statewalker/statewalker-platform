---
"@statewalker/core.host": minor
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
---

The core packages' names and boundaries before the first publish (statewalker/statewalker-root#952, ADR package-names-and-boundaries; after #948). `core.sdk` is what fragments are written against: it was `core.kernel`, and now also holds access (`./access`, `./access/tokens`, `./access/peer`) and the registry of files backends (`./files`). `core.host` is what every host shares: it was `core.app-runtime`, with the one HTTP entry as `./edge`. `core.shell.browser` is the page: `core.page.browser` (now `./connection` and `./vault`) and `core.workbench.view-shadcn` in one package. None of the old names was published.
