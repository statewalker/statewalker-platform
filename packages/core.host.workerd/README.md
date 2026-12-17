# @statewalker/core.host.workerd

The Worker hosts (workerd, CellB, Cloudflare): the app runtime's Worker with its three Durable Object classes and the edge as its fetch, one fragment's Worker on Cloudflare, and the deployment's wrangler configurations generated from the catalog.

## Provides

- `.`: `cloudflareConfig(catalog, { prefix, compatibilityDate, main })`: the configurations of the app runtime's Worker and of each fragment Worker; with `fragmentsOverServices`, `fragmentBinding`, `workerNameOf`, `runtimeOf`, `cellEnv`, `FRAGMENT_ENTRYPOINT` and the types `CloudflareConfig`, `WranglerConfig`, `FragmentService`.
- `./worker`: `runtimeWorker(catalog)`, the app runtime's Worker (`AppRuntimeDO`, `FragmentDO`, `ProfileDO` and `default`, its fetch); `fragmentWorker(fragment)`, one fragment's Durable Object and named entrypoint.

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
export const { AppRuntimeDO, FragmentDO, ProfileDO } = worker;
export default worker.default;
```

This is an application's `src/hosts/entry-workerd.ts`; its build calls `cloudflareConfig` for the Cloudflare deployment.

## Test

`tests/workers.test.ts`: the runtime Worker, a fragment's Worker, and the Cloudflare configurations from the catalog, over the stand-ins in `tests/cloudflare-workers.ts`. More in `apps/platform-model/test/cloudflare.test.ts`. `pnpm test`.
