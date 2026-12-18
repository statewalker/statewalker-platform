# @statewalker/core.host.workerd

Runs an application's app runtime as a Worker, on workerd, CellB or Cloudflare: the Worker with its three Durable Object classes and the platform's edge as its fetch, one fragment's own Worker for Cloudflare, and the deployment's wrangler configurations generated from the catalog.

## Provides

- `.`: `cloudflareConfig(catalog, { prefix, compatibilityDate, main? })`, the wrangler configurations of the app runtime's Worker and of each fragment's Worker (`CloudflareConfig`, `WranglerConfig`). With it: `fragmentsOverServices` and `cellEnv` (on Cloudflare, the runtime reaches a fragment's instances through the service binding of that fragment's Worker), `fragmentBinding`, `workerNameOf`, `runtimeOf`, `FRAGMENT_ENTRYPOINT` and `FragmentService`. A fragment that declares `bindings: { loader: true }` gets a Worker Loader (`worker_loaders` as `LOADER`) on its own Worker only. It imports no Worker API, so a build script on Node can use it.
- `./worker`: `runtimeWorker(catalog)`, the app runtime's Worker: `AppRuntimeDO`, `FragmentDO`, `ProfileDO` (each a thin shell over a host-free cell), `RuntimeEntrypoint` and `default`, its fetch through the edge. `fragmentWorker(fragment)`: one fragment's Durable Object and its named entrypoint, which refuses an instance of another fragment.
- On Cloudflare each fragment Worker reaches its app runtime through a service binding back (`RUNTIME_SERVICE`, the `RuntimeEntrypoint` export). That binding answers only the instance's access checks and events, so `ctx.access.check` and `ctx.emit` behave as on the other hosts. A fragment instance with no runtime to ask answers no access for a caller, never all of it.
- Both Workers give the Worker's `LOADER` (a Worker Loader: workerd's and Cloudflare's `worker_loaders`, CellB's) to the server halves of the fragments that declare it, as `ctx.loader`. An application whose fragments declare it binds `LOADER` in its Worker's configuration (`worker_loaders` in wrangler.jsonc, `workerLoader` in a workerd config).

On workerd and CellB one Worker binds every class. On Cloudflare `FragmentDO` is not bound in the runtime's Worker: each fragment's instances live in that fragment's own Worker.

## Requires

- `@statewalker/core.app-runtime` (the cells), `@statewalker/core.edge` (the fetch), `@statewalker/core.kernel` (`Catalog`, fragments), `@statewalker/core.access`.
- `@statewalker/db-sqlite-do`: the cells over Durable Object SQL storage.
- workerd, CellB or Cloudflare Workers for `./worker` (`cloudflare:workers`); `.` runs anywhere.

## Use

```ts
// an application's src/hosts/entry-workerd.ts
import "./backends.ts";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
```

`./backends.ts` registers the storage backends the application enables beside the host's own. Its build calls `cloudflareConfig(catalog, { prefix: "pm", compatibilityDate: "2026-11-01" })` for a Cloudflare deployment.

## Test

Node, over the stand-ins for `cloudflare:workers` in `tests/cloudflare-workers.ts`, `pnpm test`:

- `tests/workers.test.ts`: the runtime's Worker has its Durable Object classes and the edge as its fetch; a fragment's Worker refuses an instance of another fragment; the Cloudflare configurations come from the catalog.
- `tests/fragment-access.test.ts`: search, wiki and markdown on a fragment Worker; a caller's access checks and events over the binding back, failing closed without it.

More in `apps/files/tests/cloudflare.test.ts`, and on workerd in the applications' workerd jobs.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 4 of 8: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.access`](../core.access), [`core.app-runtime`](../core.app-runtime), [`core.edge`](../core.edge), [`core.kernel`](../core.kernel).
- Used by: [`devkit.app-shell.node`](../devkit.app-shell.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
