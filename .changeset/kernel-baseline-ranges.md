---
"@statewalker/kernel-legacy.core": minor
---

An application's baseline accepts version ranges (statewalker/statewalker-root#628): `KernelOptions.baseline` takes `BaselineEntry`s, a fragment id or `{ id, range }`, and `pickArchive(catalog, entry)` picks the archive an entry installs from a catalog of `CatalogArchive`s (id, version, hash, path): the highest version inside the range, or for a plain id the highest the catalog serves as the fragment's own. `baselineId(entry)` gives an entry's id.
