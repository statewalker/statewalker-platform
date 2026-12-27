---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.browser": patch
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": patch
---

A page draws the views of fragments installed at run time, without having been built with them.

- `appBuilder` has the option `installedClients`, off by default. With it, `buildWeb` writes the modules the page shares with installed client halves, and the page runs them for the runtime's owner. They run with the owner's session: see "Views of installed fragments" in `docs/reference/run-time-loading.md` before you turn it on.
- `clientModules()` and `attach()` give an installed archive's client half as `archives/<id>/<hash>.js`, with its `hash`. The new public method `clientHalf(id, hash)` gives its code. `clientModules()` returns a promise inside a runtime.
- An archive's client half bundles its libraries, except those in `PAGE_SPECIFIERS`. Build archives with a client half again.
- A client half that does not run no longer stops the page: its views say why.
- In a browser tab, the page can connect to a supervised runtime.
