---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app.node": minor
---

An application ships with installing on (statewalker-root#966), as the Code studio now does.

- On a server where loaded code is not kept apart (CellB on Node or Bun), nothing is installed until its operator sets `STATEWALKER_INSTALLS=on`. `Fragments.installs` is `on`, `off` or `none`, no longer a boolean.
- The Fragments view says when an install brings views that run in the owner's page, where the application allows them, and a development build that has them for the first time needs the owner's consent.
- A runtime made before its application had `runtimeSupervisor` keeps what it stored.
- Of two development builds made in a row, the last one runs, also when the first was still to start.
- A share, a rule or any other change made while an install waits for its code stays: starting the code took it back before.
- A build that does not load, made after others that still waited, leaves what ran before them.
- `buildRuntimeRelease` leaves out the server parts of the catalog's fragments: 3 MB instead of 25 MB for the Code studio. `runtimeRelease.servers` writes the modules that installed server parts get. `serve(app, "workerd")` serves an application's page with workerd.
