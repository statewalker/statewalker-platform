# @statewalker/app-shell.node

An application's build and launch configurations, shared by the old line's apps (notes, assistant, sandbox and
apps/template on the old line, all moved onto the platform; statewalker/statewalker-root#623, #763). Private: the apps of this repository
use it from the workspace.

```sh
app-shell build                 # dist/: the shell, the shared modules, the fragments' archives,
                                # CellB's ServiceWorker and shard worker
app-shell launch node           # browser | node | wrangler [--port] [--data] [--peer-id]
app-shell serve                 # dist/ as static files, without server halves
```

`app-shell` runs on the app in the current directory, or the one `STATEWALKER_APP_ROOT` names (an
app's tests set it in their vitest.config). An app is a folder with `package.json`,
`application.json`, `platform.json`, `src/main.tsx` and `fragments/`; `src/fragments-sw.ts` and
`src/fragment-shard.ts` replace the ServiceWorker and the shard worker of
`@statewalker/app-shell.browser` when the app has them.

## The catalog

In `app-shell build`, each fragment's built folder (`dist/archives/<id>/`, and
`<id>@<version>/` for each later version its `upgrades/` holds) is packed by
`@statewalker/fragment-build.node` into `dist/archives/<id>-<version>.fragment.json`, one
content-hashed archive (statewalker/statewalker-root#628). A fragment folder with a
`fragment.config.ts` has its root files generated from it first. `dist/archives/index.json` is the
catalog:

```json
{
  "fragments": ["org.statewalker.fragment-files"],
  "upgrades": {},
  "archives": [
    {
      "id": "org.statewalker.fragment-files",
      "version": "0.1.0",
      "hash": "sha256:…",
      "path": "org.statewalker.fragment-files-0.1.0.fragment.json",
      "root": "org.statewalker.fragment-files/"
    }
  ]
}
```

`fragments` and `upgrades` are the ids served and the later versions offered as upgrades, as before;
`archives` lists every archive with its id, version, hash and path, `root` the folder its files
are served from unpacked, and `upgrade: true` for a version only offered as an upgrade. The browser
boot picks the archive of each baseline entry from it (`pickArchive`, kernel-legacy.core).

## Modules

- `@statewalker/app-shell.node/launch`: `launch(mode, { port, data, peerId })` starts a launch
  configuration and gives `Launched` (`url`, `mode`, `close()`, and the host operations the tests
  drive); `serverFragments()` lists the server halves a server host runs.
- `@statewalker/app-shell.node/runtimes`: the runtimes a test file covers that this run tests
  (`runtimes(covered)`, `NOTES_RUNTIMES`), `missing(runtime)`.
- `@statewalker/app-shell.node/workerd`: an app on workerd (statewalker/statewalker-root#737):
  `workerdHost({ catalog, ingress, fragments, data, out })` bundles the ingress Worker and each
  catalog fragment's server half, generates workerd's `.capnp` (`workersOf`, `workerdConfig`: one
  service per fragment named by its id, the service bindings of the ingress's wrangler.jsonc,
  Durable Objects under `<service>-<class>` on one disk) and runs the npm `workerd` the pnpm
  catalog pins; `stop()` then `start()` is a process restart. apps/notes' seam 2 runs on it.
- `@statewalker/app-shell.node/static-server`: `serveStatic(dir, port, options)`.
- `@statewalker/app-shell.node/relay`, `/ws-bridge`, `/dev-migrations`: the launch's relay of the
  HTTP and MCP endpoints to a page, its WebSocket bridge to a server half, and the class migrations
  it applies under `wrangler dev`.

The scripts were apps/notes' `scripts/`; `tests/` holds their unit tests.
