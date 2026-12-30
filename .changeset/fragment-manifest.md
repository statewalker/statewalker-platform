---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/devkit.app.node": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
---

Fragment archives have stable file names and a manifest of version 1 (statewalker-root#1138).

- `fragment.json` says what the fragment requires, its commands with their access levels, its permissions, hosts, data version and source commit, and the SHA-256 of each file. Its schema is `@statewalker/core.sdk/fragment.schema.json`. The author's fields are in `package.json`, under `statewalker`.
- An archive carries the styles of its client half, `client.css`, which the page applies in that fragment's views alone. `@statewalker/core.ui.view-shadcn` exports the Tailwind theme as `./theme.css`.
- A host provides the core packages and the `/api` of the `system.*` fragments; an archive carries every other fragment's `/api` that it uses.
- `buildFragmentArchive` has the option `release`, and `checkFragmentRelease` builds a release again and compares. `buildFragmentArchive` returns `FragmentManifest`; `archiveHalf` and `archiveManifest` are replaced by `archiveFile` and `fragmentManifest`.
- Stores still take and run archives of the earlier form.
