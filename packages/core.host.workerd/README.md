# @statewalker/core.host.workerd

Runs an application's app runtime as a Worker, on workerd, CellB or Cloudflare: the Worker with its three Durable Object classes and the platform's edge as its fetch, one fragment's own Worker for Cloudflare, the config `workerd serve` runs a Worker from (with workerd's own Workflows engine for its Workflows), and the deployment's wrangler configurations generated from the catalog.

## Provides

- `.`: `workerdConfig({ name, modules, compatibilityDate, address, data, durableObjects?, vars?, workflows?, network?, loader? })` (statewalker/statewalker-root#877): the `config.capnp` text `workerd serve` runs a Worker from (`capnp`), the arguments that serve it (`args(file)`) and the directories it stores in (`disks`). With `loader`, the Worker has a Worker Loader bound as `LOADER` (workerd's `workerLoader`, which `args` serves with `--experimental`; statewalker/statewalker-root#790). The devkit's workerd host writes its config with it. Each Workflow (`{ binding, name, className }`, a `WorkflowEntrypoint` class the Worker exports) runs on workerd's own engine, wired as `workerd serve` wires a wrangler `workflows` entry:
  - the engine service on the bundled `/workerd/workflows.js`, with each Workflow's instance namespace, its disk (`<data>/workflows`) and `WORKFLOWS`;
  - the Worker's `workflowsEngine`, and the Workflow's binding over `cloudflare-internal:workflows-api`;
  - the engine is experimental, so `args` adds `--experimental`. `checkWorkflows` refuses a Workflow name workerd and Cloudflare do not take, and a name or binding given twice.
- `.`: `wranglerWorkflows(catalog)`, the same as a wrangler configuration's `workflows`, for CellB, which runs the app runtime's Worker from one.
- `.`: `catalogWorkflows(catalog)`, the catalog's Workflows (fragments' `bindings.workflows`, statewalker/statewalker-root#879) as `workerdConfig` takes them for the app runtime's Worker: each bound and named as core.kernel `workflowsOf` says, its class the Worker's export of that name.
- `.`: `cloudflareConfig(catalog, { prefix, compatibilityDate, main? })`, the wrangler configurations of the app runtime's Worker and of each fragment's Worker (`CloudflareConfig`, `WranglerConfig`). A fragment's Workflows are declared in its own Worker (wrangler `workflows`, run on Cloudflare's Workflows), each named after the deployment's prefix, as a Workflow's name is the account's; a fragment with Workflows and no server half has no Worker to run them, an error. With it: `fragmentsOverServices` and `cellEnv` (on Cloudflare, the runtime reaches a fragment's instances through the service binding of that fragment's Worker), `fragmentBinding`, `workerNameOf`, `runtimeOf`, `FRAGMENT_ENTRYPOINT` and `FragmentService`. A fragment that declares `bindings: { loader: true }` gets a Worker Loader (`worker_loaders` as `LOADER`) on its own Worker only. It imports no Worker API, so a build script on Node can use it.
- `./worker`: `runtimeWorker(catalog)`, the app runtime's Worker: `AppRuntimeDO`, `FragmentDO`, `ProfileDO` (each a thin shell over a host-free cell), `RuntimeEntrypoint` and `default`, its fetch through the edge, and `workflows`: one class per Workflow of the catalog, by its name (workerd runs one Workflow per class), each extending `WorkflowEntrypoint` and running its fragment's class (core.app-runtime `fragmentWorkflowClasses`). An entry exports each under its name: an application's build generates those exports (devkit.app-shell.node `buildWorkerd`). The fragment cells give the Worker's Workflow bindings to the fragments that declare them, as `ctx.workflows`. `fragmentWorker(fragment)`: one fragment's Durable Object class, an instance per app runtime named `<app runtime>/<fragment id>`, its named entrypoint, which refuses an instance of another fragment, and its Workflows' `workflows`, the same way. Both take `{ alarms }`: `alarms({ ctx, env, kind })` returns the `{ set, delete }` port an object's alarm goes to instead of its own `ctx.storage` alarm (a Durable Object facet cannot set alarms, so the supervisor that runs it passes a port that reaches the supervisor; statewalker-root#995). `runtimeWorker` also gives `ArchiveStoreDO`, the host's archive store (statewalker-root#980): an application that installs fragments from it exports the class and binds it as `STORE` (`ARCHIVE_STORE_OBJECT` beside `RUNTIME_DURABLE_OBJECTS`, which leave it out: an entry that doesn't export it would not start).
- `./worker`, the fragment supervisor (statewalker-root#981): given `shared`, the host release's shared modules (`SharedModulesMap`; devkit.app-shell.node `buildSharedModules`, with `FACET_SPECIFIER` among them), `runtimeWorker(catalog, { shared })` makes `FragmentDO` a supervisor. An instance whose app runtime installed its fragment from the archive store loads exactly one dynamic worker, code id `<fragment id>@<server hash>` (`+loader` when the archive declares the loader: `codeIdOf`), from that archive, and runs the server half in a facet (`fragmentSupervision`, `serverCode`). The facet holds the fragment's own storage and is restarted on the new code when the runtime upgrades the fragment, its storage kept; a purge deletes it. The supervisor keeps the envelope and the access checks, the alarm, the key registry and the purge; the facet reaches them through a host bound to each call. The facet's env holds only what the archive's manifest declares: `LOADER`, a forwarding stub of the host's Worker Loader (`LoaderForward`, which `runtimeWorker` gives and the entry exports), for a fragment that declares `bindings.loader`; no other binding, secret or variable. Every other instance runs the catalog's compiled-in server part. The Worker binds `STORE` and `LOADER`. Loaded server halves have no Workflows or jobs yet (statewalker-root#983).
- `./worker`: `FacetSlot`, what both supervisors share (`supervision.ts`): one facet on one code id at a time, aborted and started again on a new code id with its storage kept, deleted with its storage, and its `stats()` (the code it runs, its starts, the dynamic workers the object loaded).
- `./facet`: `serverFacet(module)`, the facet's Durable Object class over an archive's server module; the dynamic worker's generated main exports it. `.`: `FACET_SPECIFIER`, `SharedModulesMap` and `sharedModulesFor(shared, specifiers)`, the part of the map some modules reach.
- `./worker`: `runtimeSupervisor(release)`, the app runtime's **supervisor** (statewalker/statewalker-root#982, ADR generic-fragment-do-and-run-time-loaded-code point 3): an `AppRuntimeDO` that holds no runtime code. It loads exactly one Worker Loader dynamic worker per repository version, code id `runtime@<repository version>`, and runs the app runtime in its facet `runtime`. That code is the host release's runtime modules (`RuntimeRelease`: the runtime core, the platform modules fragments import and the compiled-in catalog, built once per release by the devkit's `buildRuntimeRelease`), plus the runtime half of every archive the runtime installed from the store (`STORE`, in its owner's scope), as `<id>@<runtime hash>.js`, with a main that imports only those (`runtimeCode`, `runtimeFacet`). Install, upgrade and remove ask for new code through the runtime's repository port (`WorkerOptions.repository`). Once that call returns, the supervisor starts the facet on the new code (its SQLite stays) and calls `settle`, which applies the change or goes back. The facet's alarm is the supervisor's, and its WebSocket upgrades go through the supervisor's fetch. It reaches the namespaces and the supervisor through `RuntimeNamespace` and `RuntimeSupervision`, which the Worker exports beside it and passes as `ctx.exports` stubs. The facet gets the Worker's text variables and no other binding. The Worker binds a Worker Loader as `LOADER` and the store as `STORE`. On workerd now; CellB waits for statewalker/cellb.dev#500 and #501.
- On Cloudflare each fragment Worker reaches its app runtime through a service binding back (`RUNTIME_SERVICE`, the `RuntimeEntrypoint` export). That binding answers only the instance's access checks and events, so `ctx.access.check` and `ctx.emit` behave as on the other hosts. A fragment instance with no runtime to ask answers no access for a caller, never all of it.
- Both Workers give the Worker's `LOADER` (a Worker Loader: workerd's and Cloudflare's `worker_loaders`, CellB's) to the server halves of the fragments that declare it, as `ctx.loader`. An application whose fragments declare it binds `LOADER` in its Worker's configuration (`worker_loaders` in wrangler.jsonc, `workerLoader` in a workerd config).

On workerd and CellB one Worker binds every class. On Cloudflare `FragmentDO` is not bound in the runtime's Worker: each fragment's instances live in that fragment's own Worker.

## Requires

- `@statewalker/core.app-runtime` (the cells), `@statewalker/core.app-runtime/edge` (the fetch), `@statewalker/core.kernel` (`Catalog`, fragments), `@statewalker/core.app-runtime/access`.
- `@statewalker/db-sqlite-do`: the cells over Durable Object SQL storage.
- workerd, CellB or Cloudflare Workers for `./worker` (`cloudflare:workers`); `.` runs anywhere. `workerd` (a dev dependency) for the Workflows test.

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

- `tests/workers.test.ts`: the runtime's Worker has its Durable Object classes and the edge as its fetch; a fragment's Worker refuses an instance of another fragment; the Cloudflare configurations come from the catalog, a fragment's Workflows declared in its own Worker.
- `tests/fragment-workflows.test.ts` (statewalker/statewalker-root#879): a test application's Worker (`tests/fixtures/entry-flows.ts`, bundled by Rolldown, the test fragment of core.app-runtime/testing) under real `workerd serve` from `workerdConfig` with `catalogWorkflows`, driven through the edge: the fragment starts its Workflow through `ctx.workflows` and follows it to the end; workerd stopped and started again mid-run, the instance resumes from its last completed step; another app runtime, or another fragment, gets or terminates none of its instances.
- `tests/workflows.test.ts` (statewalker/statewalker-root#877): a test Worker's Workflow (`tests/fixtures/workflow-worker.js`) under real `workerd serve` from `workerdConfig`: its steps, a sleep and an event; workerd stopped and started again during the sleep, the instance resumes from its last completed step, which does not run again.
- `tests/fragment-supervisor.test.ts`: a code id names the bindings its archive declares, so archives that differ only in them never share a worker's env.
- `tests/alarm-port.test.ts`, `tests/keyed-instances.test.ts`: the alarm port and keyed instances on workerd. The runtime supervisor runs on workerd in the devkit's `tests/runtime-supervisor.test.ts` and `tests/limits/runtime-fragments.ts`, which build its release and the archives it loads.
- `tests/fragment-access.test.ts`: search, wiki and markdown on a fragment Worker; a caller's access checks and events over the binding back, failing closed without it.

The fragment supervisor's scenario (install, restart with the alarm, upgrade, remove and reinstall, keyed instances, the facet's env, a purge) runs on workerd in devkit.app-shell.node's `tests/fragment-supervisor.test.ts`. More in `apps/files/tests/cloudflare.test.ts`, and on workerd in the applications' workerd jobs.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 4 of 8: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.app-runtime`](../core.app-runtime), [`core.kernel`](../core.kernel).
- Used by: [`devkit.app-shell.node`](../devkit.app-shell.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
