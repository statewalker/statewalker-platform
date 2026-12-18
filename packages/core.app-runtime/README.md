# @statewalker/core.app-runtime

The app runtime: the runtime, fragment-instance and profile cells (Durable Objects on every host), the RPC each cell kind answers, and the runtime's view hub on `@statewalker/webrun-views`. The hosts (workerd, Node in process, CellB in a tab) construct the cells; this package holds no host code.

## Provides

- `.`: the cells `RuntimeCell`, `FragmentCell`, `ProfileCell` and their `Env` (`CellNamespace`, `CellStub`); a fragment instance's `alarm()` is its host's alarm, set through `ctx.alarm` (`AlarmPort`). The runtime's public methods include, besides the JSON API, `httpCommand` and `httpRoute` (a command over HTTP), `forward` (a request to a server half's `fetch`) and `openapi` (its OpenAPI document, filtered by the authorizer to what the caller may call), all reached through `entry`. Its internal `instanceEvent` delivers a fragment instance's `ctx.emit` to the fragment's listeners (`f.on`); its `proposeInstall` records the fragments proposed to the owner (`describe().proposals`) until `install` or a `block` consent clears them.
- `.`: the RPC: `dispatch`, `METHODS`, `isKind`, `isPublic`, `runtimePrefix` and `runtimeRoute` (a runtime's one prefix, `/runtimes/<user>/<name>/`), `apiPath`, `contentPath`, `connectionPath`, `connectionOf` (`<prefix>/ws/<kind>`, or the old `/ws/<kind>/<runtime>`).
- `.`: the view hub `RuntimeViews`, the files backends' registry (`registerFilesBackend`, `filesBackends`, `openFiles`) and their watchers' (`registerFilesWatcher`, `filesWatchers`, `watchFiles`: what a fragment instance's `ctx.watch` uses), `PageFilesHub`, `sqlKv`, `dropTables`.
- `./page`: the page's end of its storage connection: `servePageFiles`, `socketPort`, `runtimePrefix`, `apiPath`, `contentPath`, `connectionPath`, `VaultResponder`.
- `./testing`: `Subscriber`, a test client of the view hub.

## Requires

- `@statewalker/core.kernel` (the model; `./a2ui`, surfaces), `@statewalker/core.access` (the authorizer).
- `@statewalker/db-sqlite-do` (Durable Object SQL storage), `@statewalker/webrun-files`, `webrun-files-rpc` and `webrun-files-sqlite` (projects' files), `@statewalker/webrun-views` (the view hub).
- A host that gives each cell a Durable Object storage: `@statewalker/core.host.node`, `@statewalker/core.host.workerd`, or CellB.

## Use

A host constructs the cells and answers their calls with `dispatch`; a host's backends register with `registerFilesBackend("<name>", (spec) => filesApi)`. The page imports `@statewalker/core.app-runtime/page` for its storage connection.

## Test

`tests/views.test.ts` (the view hub: surfaces, writes across connections, snapshot and restore), `tests/connection.test.ts` (connection paths), `tests/entries.test.ts` (what each entry exports). The cells run end to end in every application's tests (apps/files' and apps/notes' most). `pnpm test`.
