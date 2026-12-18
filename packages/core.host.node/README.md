# @statewalker/core.host.node

The in-process host on Node: the app runtime's cells in one process, over stand-ins for Durable Object storage (node:sqlite), for fast runs, development servers and tests (`localHost(catalog)`); and `./backends`, the Node files backend.

## Provides

- `.`: `localHost(catalog, { debug, storage, env, bindings })`: the cells with the Worker's env shape (`RUNTIME` / `FRAGMENT` / `PROFILE` namespaces, every call cloned as RPC does); `fetch(request)` (the edge), `login(user)` (a token from the development issuer), `connect(runtime)` (a subscriber connection to a runtime's view hub over a MessageChannel), `api` (a Durable Object called directly, for tests), `sleep()` (drops every live cell, keeps the storages), `alarms()` and `runAlarms()` (the alarms of runtimes and of fragment instances, `ctx.alarm`). `bindings` are the host bindings it gives the fragments that declare them (core.kernel `HostBindings`): none by default, as the in-process host has no Worker Loader of its own. Storages are in memory by default; `storage` keeps them elsewhere (in files, with `@statewalker/devkit.app-shell.node`'s `fileDoStorages`).
- `./testing`: `testApplication(fragments, { owner, settings, offered })`, a fragment's test application (statewalker-platform#338): a minimal application of the given fragments (the one under test and what it requires) in an app runtime of this host, driven through the edge as its owner (`call`, `run`) or another user it is shared with (`callAs`, `runAs`), with `connect(user)` (a member's subscriber connection) and `sleep()`. A fragment's own tests use it to test it through its commands.
- `./backends`: importing it registers the `node` files backend, a project in a directory of the machine (`{ backend: "node", root: "/abs/dir" }`), and its watcher: `fs.watch` over the directory, recursive, reporting the paths changed outside the runtime in batches (`WATCH_BATCH_MS`). The host itself registers no fragment.

## Requires

- `@statewalker/core.app-runtime` (the cells), `@statewalker/core.edge` (its `fetch`), `@statewalker/core.kernel` (`Catalog`), `@statewalker/core.access` and `@statewalker/webrun-biscuit` (the gateway's keys).
- `@statewalker/db-sqlite-do` (its `fake`: node:sqlite with Durable Objects' limits), `@statewalker/webrun-files-node` (the `node` backend).
- Node with `node:sqlite`.

## Use

```ts
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";

const host = localHost(catalog, { debug: true });
const response = await host.fetch(new Request("http://local/api/runtime/…"));
```

An application's `src/hosts/entry-node.ts` and its tests start it this way.

## Test

`tests/agent-exposure.test.ts` (statewalker/statewalker-platform#363): an agent's token runs only the commands exposed to agents, at the entry and in process (a tool running another command), while its user runs them all. `tests/local-host.test.ts`: a runtime is created and runs a command through the edge, `sleep` keeps its state; `./backends` registers the node backend. `tests/instance-events.test.ts`: an instance's `ctx.emit` reaches `f.on`; a file written outside a `node` storage is reported by its watcher; a backend with no watcher answers undefined; `proposeInstall` records proposals until the owner installs or blocks them. `tests/member.test.ts` (statewalker/statewalker-root#787): `RuntimeApi.member` gives a member's level as the access list holds it now (changed, taken back, through a team the member's latest token named) and `Access.ofMember` their path rules, for URIs of any scheme. Most of the applications' tests run on this host. `pnpm test`.
