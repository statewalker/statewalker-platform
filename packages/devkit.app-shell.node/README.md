# @statewalker/devkit.app-shell.node

The tooling that builds, serves and tests an application on Node: it bundles an application for each host (its Worker, its Cloudflare deployment, its page with the fragments' client halves), serves its page for a person or a test, and runs the application's cross-host scenario on every host. No application loads it at run time.

## Provides

- `appBuilder({ root, catalog, fragmentFolder, vendor })`, with Rolldown, by an application's folder conventions (`src/hosts/entry-*.ts`, an optional `src/hosts/backends.ts`, `web/main.tsx`, `web/styles.css`, `web/cellb-host.ts`, an optional `web/assets/`, `wrangler.jsonc`). It returns:
  - `buildWorkerd()`: `workerd/worker.js` and `workerd/worker-node.js` (the Worker CellB on Node loads). When the catalog's fragments declare Workflows, each entry is bundled through a module generated beside it (`workerd/<entry>.generated.ts`) that also exports each Workflow's class under its name (statewalker/statewalker-root#879); the entry then exports `workflows` (`export const { …, workflows } = runtimeWorker(catalog)`);
  - `buildWeb()`: `web/build`: the page, the fragments' client halves (with the entries a half declares, `client.entries`: `fragments/<id>/<name>.js`, a page an iframe loads) and assets, the application's own assets (`web/assets/` -> `assets/`: its brand's logo, favicon and fonts), CellB's worker host, the Worker for the browser, and the `vendor` files the page loads at run time; With Workflows, its `worker.js` comes from `entry-browser.ts` through the same generated module, and its `wrangler.json` declares them.
  - `buildCloudflare(prefix)`: `cloudflare/`, the app runtime's Worker and one Worker per fragment with a server half, each with its `wrangler.json`; for an application whose app runtimes are supervised (`runtimeRelease`), one Worker with its own `wrangler.jsonc`'s bindings, deployed once whatever fragments its runtimes install (statewalker/statewalker-root#984);
  - `catalogFragments`.
- `servePage({ root, port, fetch, connect, hosts, hosting })`: the application's `web/` on 127.0.0.1 (nothing outside it); a runtime's routes, the JSON API, login and discovery (`/runtimes/…`, `/api/…`, `/auth/…`, `/.well-known/…`) answered by the host's `fetch`; and the page's connections (`/runtimes/<user>/<name>/ws/<runtime|events|storage>`, or the old `/ws/<kind>/<name>`) bridged to the runtime's end that `connect` gives.
  - `hosts` serves named hosts from a folder of their own, at their root: a path is that folder's file, any other path its `index.html`. A fragment's session origins on the loopback are served this way: PeerShare's `ps-<name>.localhost` get its session shell.
  - `hosting` is the applications' hosting needs (`hostingOf(catalog)`): with `crossOriginIsolated`, everything the page's origin serves carries COOP `same-origin` and COEP `require-corp`, and the `hosts` (frames the page embeds) COEP and CORP `cross-origin`. `./hosts` passes the `HostApp`'s catalog's, so every host's page is isolated alike.
- `schemaVendorsOf(fragment)`, `checkersIn(bundle)`, `CHECKER_MARKERS` (statewalker/statewalker-root#1031): the schema checkers a fragment's own schemas need (its commands' and its stored state's Standard Schema vendors) and those a built bundle carries (`@cfworker/json-schema` for the kernel's `s.*`, Valibot). No host or cell installs a validator, so a build test checks that a fragment's Worker carries what its schemas need and no other.
- `binOf(root, name)`: the binary `name` of the packages installed for an application's folder, its own `node_modules/.bin` or the nearest above it (a test application inside a fragment's folder has none of its own); `buildWeb` runs Tailwind from it.
- `copyAssets` (a fragment's declared asset files, a multi-locale sidecar's in a folder per locale; one missing or undeclared fails the build), `webInputs` (the page build's inputs), `acceptWebSocket` and `bridge` (a Node server's WebSocket upgrade, relayed to the runtime's end of a connection).
- **Fragment archives** (statewalker/statewalker-root#979, ADR generic-fragment-do-and-run-time-loaded-code points 5 and 8): a fragment built alone, for hosts that load fragments at run time.
  - `buildFragmentArchive(folder, { shared, out })` writes `fragment.json` (id, version, package, and per half its `file`, content `hash` and kept `imports`) and one module per half: `runtime` (`src/index.ts`, the definition; also `server` when the fragment has a server part) and `client` (its declared `client.source`, every bare import left to the page). The platform's modules (`@statewalker/core.*`, and the `/api` entries of `system.*` and `fragment.*`: `isHostSpecifier`) stay imports and must be in `shared`, or the build fails naming them; every other library is bundled in. The same source gives the same hashes wherever its folder is.
  - `buildSharedModules(specifiers, { from })`: the host release's map, a Worker Loader modules map with each module named by its specifier and what each module imports. `modulesFor(shared, specifiers)` is the part one code id needs: on workerd every module given to a dynamic worker costs memory per code id, imported or not.
  - `buildRuntimeRelease({ catalog, from, specifiers? })` (statewalker/statewalker-root#982): the host release's runtime modules for core.host.workerd's `runtimeSupervisor`: the map of the runtime core and `RELEASE_SPECIFIERS` (the kernel's entries, which a fragment's runtime half imports) plus `specifiers`, resolved from `from`, and the compiled-in catalog's module (its default export). An archive built against the same specifiers loads into it. `appBuilder`'s `runtimeRelease: { catalog, specifiers? }` makes `buildWorkerd` write it to `workerd/runtime-release.json`, which a supervised application's entry imports.
  - `buildRepositoryArchives(folders, { out? })`: every folder against one map of the platform modules they import, each archive in its fragment's `dist/archive` or where `out(folder)` says. `pnpm run archives` runs it over `fragments/` (the root's `tests/fragment-archives.test.ts` too).
- `./hosts`: an application's cross-host scenario on every host (`HOSTS`). On workerd, the Durable Objects its `wrangler.jsonc` binds beyond the runtime's and the fragments' (its archive store, `STORE`) and the Workflows it declares (the loaded fragments' one, `FRAGMENT_WORKFLOW`) are bound too, as CellB binds them. `runOnHost(app, host, scenario)` starts `node` (core.host.node in this process), `workerd` (a generated `config.capnp`, with the catalog's Workflows on workerd's engine, and a Worker Loader as `LOADER` when the application's `wrangler.jsonc` binds one), `cloudflare` (`wrangler dev` over `buildCloudflare`'s Workers, local mode), `cellb` (CellB on Node), `bun` (`cellb-server`, CellB in a Bun process) or `browser` (CellB in a headless Chromium's tab, the calls through the page's `window.pm`). It gives the scenario the host's JSON API, connections, sleep, extra storages, an S3 bucket and the edge (`HostRun`; in the browser, the page too), and stops the host.
  - `serve(app, kind, port)` serves the page for a person (node, cellb, browser); `serveLocalPage` serves it over an in-memory local host; `pageScreenshots(app, shots)` takes the page's screenshots on the browser host; `withChromium`, `launchChromium`, `cellbProject` (a CellB project folder over the application's `wrangler.jsonc`, with the catalog's Workflows), `authVars`.
  - The scenarios' kit: `viaFetch`, `devLogin`, `userOf`, `nodeMount`, `s3Target` (`S3_TEST_ENDPOINT`), `minimalPdf`.
  - An application names itself as a `HostApp`: its folder, name, catalog, builds, its own storage backends and its page server's extra hosts.

## Requires

- `@statewalker/core.kernel` (`Catalog`, fragments, `hostingHeaders`), `@statewalker/core.app-runtime` (connection paths and ports), `@statewalker/core.host.workerd` (`cloudflareConfig`).
- `@statewalker/cellb` (its browser Worker bundling), `rolldown`.
- For `./hosts`: `@statewalker/core.host.node`, `@statewalker/core.app-runtime/access`, `@statewalker/webrun-biscuit` (the gateway's key pair), `playwright-core`, `@aws-sdk/client-s3`; the application's own `workerd` and `wrangler`, resolved from its folder.
- Node with `node:sqlite`. Packages resolve from the application's `package.json`, not from here.

## Use

```ts
// an application's scripts/build.ts
import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";

export const root = new URL("..", import.meta.url).pathname;
const fragmentFolder = (id: string) =>
  new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({ root, catalog, fragmentFolder });
export const app: HostApp = { root, name: "files", catalog, buildWorkerd, buildWeb, buildCloudflare };
```

Its `scripts/run.ts` then calls `runOnHost(app, host, scenario)` with the part of the scenario that is its own, or `serve(app, "node", 8080)` for a person.

## Test

Node, `pnpm test`:

- `tests/build.test.ts`: a fragment's declared assets are copied, a missing or undeclared one fails the build, a multi-locale sidecar's come from its locale's folder; the page's inputs hold each client half and the entries it declares.
- `tests/serve-page.test.ts`: `web/` is served with its types and nothing outside it; the JSON API, login, a runtime's prefix and discovery go to the host's `fetch` with every header; a `fetch` that throws is a 500; a connection at the runtime's prefix is bridged by `connect`, a malformed name refused; a named host is served from its own folder; the hosting headers on the page and its frames.
- `tests/ws-server.test.ts`: a message sent in fragments arrives whole, once.
- `tests/runtime-supervisor.test.ts` (statewalker/statewalker-root#982): the supervised test application (`tests/fixtures/supervised-app`) on workerd, CellB on Node, CellB in a browser tab and, as Cloudflare's one Worker, `wrangler dev`. A fragment built alone and found only in the store installs into a running runtime and answers its commands, upgrades to its next version's code, and its removal makes its command fail as `contribution-removed`. A fragment whose requirement nothing meets is refused and the runtime stays on its code. The runtime's connections and alarm go through the supervisor, a restarted host starts it on its repository's code, and the object holds one dynamic worker throughout.
- `tests/fragment-supervisor.test.ts` (statewalker/statewalker-root#981): the supervisor test application (`tests/fixtures/supervisor-app`) on workerd, CellB on Node and CellB in a browser tab. A fragment's archives (v1, v2) from the store run in each `FragmentDO`'s facet, one dynamic worker per object: its data and alarm survive a restart, an upgrade, and a remove followed by a reinstall; keyed instances keep their own; the facet's env holds only the declared `LOADER`, no secret; a removal with its data purges the facet. A warm call stays within 2x of the prototype's (22 ms on workerd, 48 ms on CellB), checked off CI (CI only logs it).
- `tests/run-time-workflows.test.ts` (statewalker/statewalker-root#983): a host with no fragment compiled in and one Workflow declared (`tests/fixtures/workflows-app`), on workerd, CellB on Node and CellB in a browser tab. A fragment installed from the store starts Workflows, by their API and as jobs; it is upgraded and the host restarted mid-run; each instance finishes on the code it started with, every step once, and a new one runs the new code.
- `tests/worker-tab.ts`: CellB in a browser tab without the application's page, for the fixtures that have none: the tab's Dedicated Worker runs the Worker through core.host.browser's `serveBrowserHost`, the test calls and connects through its message protocol, and a restart reloads the tab.
- `tests/limits/runtime-fragments.ts` (`node tests/limits/runtime-fragments.ts <workerd|browser> [--fragments 500] [--one-by-one]`, CI's `runtime supervisor limits` jobs): 500 fragments from the store installed into one runtime as one change and each called, against memory and restart budgets (`RUNTIME_MB_BUDGET`, `RESTART_MS_BUDGET`). Measured on a 4-core container: 204 MB, 590 ms on workerd; 504 MB (all of Chromium), 2.4 s on CellB in a browser tab. On workerd each distinct runtime code stays loaded, about 11 MB each, so 500 installs one by one take about 5.5 GB.
- `tests/cloudflare/` (statewalker/statewalker-root#984): the one Worker of a supervised application on Cloudflare, measured. `node tests/cloudflare/measure.ts local [--quick]` runs it under `wrangler dev` (CI's `one Worker (cloudflare)` job runs the quick part): a fragment is installed into a running runtime and upgraded while it runs, with a Workflow in flight; the script times new pairs, warm calls and the alarm through the supervisor, and tries the limits on dynamic workers in flight, archive sizes and fragments per runtime. `bash tests/cloudflare/wizard.sh` walks a person through the same on their own Cloudflare account (Workers Paid): it builds, deploys, measures and deletes. The deployed Worker answers nothing without the key the wizard makes.
- `tests/server-port.test.ts`: a host's server never runs a scenario against another process on its port: a port already served, or a server that exits before it serves, fails the run; `freePort` gives each server a port of its own.
- `tests/standard-schema/` (statewalker/statewalker-root#1031): a test application whose fragments write their commands and stored state in Valibot and `s.*`, one of them all in Valibot. Its scenario: Valibot checks commands in its own words, a declared error's ceiling holds, a `put` its schema refuses stores nothing in the instance, and what was stored survives a sleep. `standard-schema.test.ts` runs it in process and checks that each fragment's Cloudflare Worker carries the checkers its schemas need and no other (the one all in Valibot carries no `@cfworker/json-schema`); `node tests/standard-schema/run.ts workerd|cloudflare` (the CI jobs `standard schema (workerd)` and `standard schema (cloudflare)`) runs the scenario on those hosts.

The hosts themselves run in every application's CI jobs, and `apps/files/tests/serve-restart.test.ts` checks `serve node`'s data directory across a restart.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Tooling**, beside the layers: builds and runs applications on every host; never loaded by one.

- Builds on: [`core.app-runtime`](../core.app-runtime), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.kernel`](../core.kernel).
- Used by: [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
