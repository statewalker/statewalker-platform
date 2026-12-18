# @statewalker/devkit.app-shell.node

The application shell on Node: the bundles of an application on the platform (its Worker for workerd and CellB, its Cloudflare deployment generated from the catalog, its page with the fragments' client halves and assets), the WebSocket upgrade and bridge a Node server uses, and Durable Object storages kept in files.

It is not in the core: it is the platform's tooling, family `devkit` (the human's decision on statewalker/statewalker-root#836); no application loads it at run time.

## Provides

- `appBuilder({ root, catalog, fragmentFolder, vendor })`, with Rolldown, by an application's folder conventions (`src/hosts/entry-*.ts`, an optional `src/hosts/backends.ts`, `web/main.tsx`, `web/styles.css`, `web/cellb-host.ts`, `wrangler.jsonc`):
  - `buildWorkerd()`: `workerd/worker.js` and `workerd/worker-node.js` (the Worker CellB on Node loads);
  - `buildWeb()`: `web/build`, the page, the fragments' client halves (with the entries a half declares, `client.entries`: `fragments/<id>/<name>.js`, a page an iframe loads) and assets, CellB's worker host, the Worker for the browser, and the `vendor` files the page loads at run time;
  - `buildCloudflare(prefix)`: `cloudflare/`, the app runtime's Worker and one Worker per fragment with a server half, each with its `wrangler.json`.
- `servePage({ root, port, fetch, connect, hosts, hosting })`: the application's `web/` served on 127.0.0.1 (nothing outside it), the JSON API and login (`/api/…`, `/auth/…`) answered by the host's `fetch`, and the page's connections (`/ws/<runtime|events|storage>/<name>`) bridged to the runtime's end `connect` gives. `hosts` serves named hosts from a folder of their own, at their root: a path is that folder's file, any other path its `index.html`. A fragment's session origins on the loopback are served this way: PeerShare's `ps-<name>.localhost` get its session shell. `hosting` is the applications' hosting needs (`hostingOf(catalog)`, statewalker/statewalker-root#859): with `crossOriginIsolated`, everything the page's origin serves carries COOP `same-origin` and COEP `require-corp`, and the `hosts` (frames the page embeds) COEP and CORP `cross-origin`; `./hosts` passes the `HostApp`'s catalog's, so every host's page (node, workerd, cloudflare, cellb, bun, browser) is isolated alike.
- `./hosts` (statewalker-platform#338): an application's cross-host scenario on every host. `runOnHost(app, host, scenario)` starts `node` (core.host.node in this process), `workerd` (a generated `config.capnp`), `cloudflare` (`wrangler dev` over `buildCloudflare`'s Workers, local mode), `cellb` (CellB on Node), `bun` (`cellb-server`, CellB in a Bun process) or `browser` (CellB in a headless Chromium's tab, the calls through the page's `window.pm`), gives the scenario the host's JSON API, connections, sleep, extra storages, an S3 bucket and the edge (`HostRun`; in the browser, the page too), and stops the host. `serve(app, kind, port)` serves the page for a person (node, cellb, browser); `serveLocalPage` the page over an in-memory local host; `withChromium`, `launchChromium`; `cellbProject` and `authVars`. The scenarios' kit: `viaFetch`, `devLogin`, `userOf`, `nodeMount`, `s3Target` (`S3_TEST_ENDPOINT`), `minimalPdf`. An application names itself as a `HostApp`: its folder, name, catalog, builds, its own storage backends and its page server's extra hosts.
- `copyAssets` (a fragment's declared asset files, a multi-locale sidecar's in a folder per locale; one missing or undeclared fails the build); `webInputs` (the page build's inputs); `acceptWebSocket` and `bridge` (a Node server's WebSocket upgrade, relayed to the runtime's end of a connection); `fileDoStorages(dir)` (one SQLite file per Durable Object key, for `localHost`'s `storage`).

## Requires

- `@statewalker/core.kernel` (`Catalog`, fragments), `@statewalker/core.app-runtime` (connection ports), `@statewalker/core.host.workerd` (`cloudflareConfig`).
- `@statewalker/cellb` (its browser Worker bundling), `@statewalker/db-sqlite-do`, `rolldown`.
- `./hosts`: `@statewalker/core.host.node`, `@statewalker/core.access`, `@statewalker/webrun-biscuit` (the gateway's key pair), `playwright-core`, `@aws-sdk/client-s3`; the application's own `workerd` and `wrangler`, resolved from its folder.
- Node with `node:sqlite`. Packages resolve from the application's `package.json`, not from here.

## Use

An application keeps its own `scripts/build.ts`: `appBuilder({ root, catalog, fragmentFolder })` on its folder, catalog, fragment folders and vendored files, then `await build.buildWeb()`. Its `scripts/run.ts` gives `runOnHost` its `HostApp` and the part of the scenario that is its own.

## Test

`tests/build.test.ts` (a fragment's bundle, the page's inputs with client entries, a Durable Object storage in a file), `tests/serve-page.test.ts` (the page's files, nothing outside `web/`, the API through `fetch`) and `tests/ws-server.test.ts` (a message sent in fragments arrives whole, once). Also `apps/files/tests/serve-restart.test.ts`. `pnpm test`.
