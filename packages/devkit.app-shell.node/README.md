# @statewalker/devkit.app-shell.node

The application shell on Node: the bundles of an application on the platform (its Worker for workerd and CellB, its Cloudflare deployment generated from the catalog, its page with the fragments' client halves and assets), the WebSocket upgrade and bridge a Node server uses, and Durable Object storages kept in files.

It is not in the core: it is the platform's tooling, family `devkit` (the human's decision on statewalker/statewalker-root#836); no application loads it at run time.

## Provides

- `appBuilder({ root, catalog, fragmentFolder, vendor })`, with Rolldown, by an application's folder conventions (`src/hosts/entry-*.ts`, an optional `src/hosts/backends.ts`, `web/main.tsx`, `web/styles.css`, `web/cellb-host.ts`, `wrangler.jsonc`):
  - `buildWorkerd()`: `workerd/worker.js` and `workerd/worker-node.js` (the Worker CellB on Node loads);
  - `buildWeb()`: `web/build`, the page, the fragments' client halves (with the entries a half declares, `client.entries`: `fragments/<id>/<name>.js`, a page an iframe loads) and assets, CellB's worker host, the Worker for the browser, and the `vendor` files the page loads at run time;
  - `buildCloudflare(prefix)`: `cloudflare/`, the app runtime's Worker and one Worker per fragment with a server half, each with its `wrangler.json`.
- `servePage({ root, port, fetch, connect, hosts })`: the application's `web/` served on 127.0.0.1 (nothing outside it), the JSON API and login (`/api/…`, `/auth/…`) answered by the host's `fetch`, and the page's connections (`/ws/<runtime|events|storage>/<name>`) bridged to the runtime's end `connect` gives. `hosts` serves named hosts from a folder of their own, at their root: a path is that folder's file, any other path its `index.html`. A fragment's session origins on the loopback are served this way: PeerShare's `ps-<name>.localhost` get its session shell.
- `copyAssets` (a fragment's declared asset files, a multi-locale sidecar's in a folder per locale; one missing or undeclared fails the build); `webInputs` (the page build's inputs); `acceptWebSocket` and `bridge` (a Node server's WebSocket upgrade, relayed to the runtime's end of a connection); `fileDoStorages(dir)` (one SQLite file per Durable Object key, for `localHost`'s `storage`).

## Requires

- `@statewalker/core.kernel` (`Catalog`, fragments), `@statewalker/core.app-runtime` (connection ports), `@statewalker/core.host.workerd` (`cloudflareConfig`).
- `@statewalker/cellb` (its browser Worker bundling), `@statewalker/db-sqlite-do`, `rolldown`.
- Node with `node:sqlite`. Packages resolve from the application's `package.json`, not from here.

## Use

An application keeps its own `scripts/build.ts`: `appBuilder({ root, catalog, fragmentFolder })` on its folder, catalog, fragment folders and vendored files, then `await build.buildWeb()`.

## Test

`tests/build.test.ts` (a fragment's bundle, the page's inputs with client entries, a Durable Object storage in a file), `tests/serve-page.test.ts` (the page's files, nothing outside `web/`, the API through `fetch`) and `tests/ws-server.test.ts` (a message sent in fragments arrives whole, once). Also `apps/platform-model/test/serve-restart.test.ts`. `pnpm test`.
