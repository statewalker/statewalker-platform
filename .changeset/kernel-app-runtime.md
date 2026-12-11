---
"@statewalker/kernel.core": minor
---

The app runtime in process (statewalker/statewalker-root#734): `AppRuntime` wakes on its first request, builds the authoritative Workspace over its files, registers lazy `Proxy` stand-ins from the contribution snapshots in its runtime configuration, and runs a fragment's `init(ctx)` only when a contribution is first used (or at wake, for eager fragments). The per-fragment `FragmentContext` offers the workspace, adapter and command registration, extensions, events, settings (`readSetting`: project → overlay → profile → application → features → default, `profile`-scoped settings skipping the first two) and l10n, and `call` to the fragment's own instance through a link the host makes on first call and again after any error; `deactivate` undoes every registration. A contribution the code no longer makes fails with `ContributionRemoved`, unregisters itself and leaves the stored snapshot. `sleep` drops everything in memory.
