---
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app-shell.node": minor
---

The fragment supervisor on workerd (statewalker-root#981). `runtimeWorker(catalog, { shared })`, given the host release's shared modules, makes `FragmentDO` a supervisor: an instance whose app runtime installed its fragment from the archive store loads one dynamic worker, code id `<fragment id>@<server hash>`, and runs the server half in a facet that holds the fragment's storage, restarted on the new code at an upgrade with its storage kept, deleted by a purge. The supervisor keeps the envelope and access checks, the alarm, the key registry and the purge (`FragmentCell`'s new `loaded` port; `ServerFacetCell` and the `./facet` entries of core.app-runtime and core.host.workerd run the facet's side). The facet's env holds only the `LOADER` forwarding stub (`LoaderForward`) for a fragment whose archive declares `bindings.loader`, which `buildFragmentArchive` now writes. The runtime answers `resolvedOf` to its instances. The devkit's workerd host passes the variables of an application's `wrangler.jsonc`.
