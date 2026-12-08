# @statewalker/app-shell.node

An application's build and launch configurations, shared by the apps (apps/notes, apps/assistant,
apps/files, apps/template; statewalker/statewalker-root#623). Private: the apps of this repository
use it from the workspace.

```sh
app-shell build                 # dist/: the shell, the shared modules, the fragments' archives,
                                # CellB's ServiceWorker and shard worker
app-shell launch node           # browser | node | wrangler | celld [--port] [--data] [--peer-id]
app-shell serve                 # dist/ as static files, without server halves
```

`app-shell` runs on the app in the current directory, or the one `STATEWALKER_APP_ROOT` names (an
app's tests set it in their vitest.config). An app is a folder with `package.json`,
`application.json`, `platform.json`, `src/main.tsx` and `fragments/`; `src/fragments-sw.ts` and
`src/fragment-shard.ts` replace the ServiceWorker and the shard worker of
`@statewalker/app-shell.browser` when the app has them.

## Modules

- `@statewalker/app-shell.node/launch`: `launch(mode, { port, data, peerId })` starts a launch
  configuration and gives `Launched` (`url`, `mode`, `close()`, and the host operations the tests
  drive); `serverFragments()` lists the server halves a server host runs.
- `@statewalker/app-shell.node/runtimes`: the runtimes a test file covers that this run tests
  (`runtimes(covered)`, `NOTES_RUNTIMES`), `missing(runtime)`, `celldBin()`.
- `@statewalker/app-shell.node/static-server`: `serveStatic(dir, port, options)`.
- `@statewalker/app-shell.node/relay`, `/ws-bridge`, `/dev-migrations`: the launch's relay of the
  HTTP and MCP endpoints to a page, its WebSocket bridge to a server half, and the class migrations
  it applies under `wrangler dev` and `celld dev`.

The scripts were apps/notes' `scripts/`; `tests/` holds their unit tests.
