# @statewalker/core.host.workerd

The Worker hosts (workerd, CellB, Cloudflare): the app runtime's Worker with its three Durable Object classes and the edge as its fetch, one fragment's Worker on Cloudflare, and the deployment's wrangler configurations generated from the catalog.

## Provides

- `.`: `cloudflareConfig(catalog, { prefix, compatibilityDate, main })`: the configurations of the app runtime's Worker and of each fragment Worker (a fragment that declares `bindings: { loader: true }` gets a Worker Loader, `worker_loaders` as `LOADER`, on its own Worker only); with `fragmentsOverServices`, `fragmentBinding`, `workerNameOf`, `runtimeOf`, `cellEnv`, `FRAGMENT_ENTRYPOINT` and the types `CloudflareConfig`, `WranglerConfig`, `FragmentService`.
- `./worker`: `runtimeWorker(catalog)`, the app runtime's Worker (`AppRuntimeDO`, `FragmentDO`, `ProfileDO` and `default`, its fetch); `fragmentWorker(fragment)`, one fragment's Durable Object and named entrypoint. Both give the Worker's `LOADER` (a Worker Loader: workerd's and Cloudflare's `worker_loaders`, CellB's) to the server halves of the fragments that declare it, as `ctx.loader`; an application whose fragments declare it binds `LOADER` in its Worker's configuration (`worker_loaders` in wrangler.jsonc, `workerLoader` in a workerd config).

## Requires

- `@statewalker/core.app-runtime` (the cells), `@statewalker/core.edge` (the fetch), `@statewalker/core.kernel` (`Catalog`, fragments), `@statewalker/core.access`.
- `@statewalker/db-sqlite-do` (the cells over Durable Object SQL storage).
- workerd or Cloudflare Workers for `./worker` (`cloudflare:workers`); `.` runs anywhere (a build script).

## Use

```ts
import "./backends.ts";
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../apps/catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default worker.default;
```

This is an application's `src/hosts/entry-workerd.ts`; its build calls `cloudflareConfig` for the Cloudflare deployment. On Cloudflare each fragment Worker reaches its app runtime through a service binding back (`RUNTIME_SERVICE`, the `RuntimeEntrypoint` export). That binding answers only the instance's access checks and events, so `ctx.access.check` and `ctx.emit` behave as on the other hosts. A fragment instance with no runtime to ask answers no access for a caller, never all of it (#428).

## Test

`tests/workers.test.ts`: the runtime Worker, a fragment's Worker, and the Cloudflare configurations from the catalog; `tests/fragment-access.test.ts`: search, wiki and markdown on a fragment Worker, a caller's access checks and events over the binding back, fail closed without it; over the stand-ins in `tests/cloudflare-workers.ts`. More in `apps/files/tests/cloudflare.test.ts`. `pnpm test`.
