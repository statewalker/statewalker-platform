---
"@statewalker/core.host.workerd": minor
"@statewalker/core.app-runtime": minor
"@statewalker/devkit.app-shell.node": minor
---

The app runtime's supervisor (statewalker-root#982): `runtimeSupervisor(release)` in core.host.workerd's `./worker` loads one dynamic worker per repository version (`runtime@<repository version>`) and runs the app runtime in a facet, so a fragment found only in the archive store installs into a running runtime, upgrades and leaves without a host restart. `RuntimeCell` takes a `RepositoryPort` (its fifth argument; `WorkerOptions.repository`), applies a change that needs new code with `settle`, takes a list of ids in `install`, and fails a removed fragment's command as `contribution-removed`. The devkit builds the host release's runtime modules (`buildRuntimeRelease`, `RELEASE_SPECIFIERS`, `appBuilder`'s `runtimeRelease`).
