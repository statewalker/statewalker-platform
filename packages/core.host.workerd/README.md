# @statewalker/core.host.workerd

Runs an application as a Worker: on [workerd](https://github.com/cloudflare/workerd) or CellB on your own server, or on Cloudflare. It gives you the Worker to export, and writes the configuration each of them needs from your application's list of fragments. It can also run fragments that were not part of the build, installed while the application runs.

## Provides

| Entry | What you use it for |
| --- | --- |
| `./worker` | The Worker. `runtimeWorker(catalog)` for an application; `fragmentWorker(fragment)` for one fragment's own Worker on Cloudflare; `runtimeSupervisor(release)` for an application whose fragments are installed at run time |
| `.` | The configuration, from a build script on Node. `workerdConfig` for `workerd serve`; `cloudflareConfig` for `wrangler deploy`; `wranglerWorkflows` and `withWranglerObjects` for CellB |
| `./facet` | What runs beside a fragment's code when it is loaded at run time: `serverFacet`, `workflowRunner`. The generated code uses it; you do not |

Reference: [every option of the configuration](../../docs/reference/core.host.workerd.md) and [loading fragments at run time](../../docs/reference/run-time-loading.md).

## Requires

- For `./worker` and `./facet`: workerd, CellB or Cloudflare Workers, with SQLite-backed Durable Objects.
- For `.`: any JavaScript runtime.
- `@statewalker/core.host`, `@statewalker/core.sdk` and `@statewalker/db-sqlite-do`.
- To load fragments at run time: a Worker Loader binding, which is experimental on workerd.

## Use

### The application's Worker

```ts
// src/hosts/entry-workerd.ts
import { runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";

const worker = runtimeWorker(catalog);
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint, workflows } = worker;
export default worker.default;
```

A Worker must export each workflow's class under its own name. The build of [`devkit.app.node`](../devkit.app.node/README.md) reads `workflows` and writes those exports.

If the application adds a storage of its own, import it in this file before the catalog, as in `import "@statewalker/system.s3/backend"`.

### Serve it with workerd

```ts
import { mkdir, writeFile } from "node:fs/promises";
import { catalogWorkflows, workerdConfig } from "@statewalker/core.host.workerd";

const { capnp, args, disks } = workerdConfig({
  name: "notes",
  modules: [{ name: "worker.js", esModule: "worker.js" }],
  compatibilityDate: "2026-11-01",
  address: "127.0.0.1:8080",
  data: "/srv/notes",
  vars: { AUTH_PUBLIC_KEY, AUTH_SECRET_KEY },
  workflows: catalogWorkflows(catalog),
});
for (const disk of disks) await mkdir(disk, { recursive: true });
await writeFile("config.capnp", capnp);
// then run: workerd ${args("config.capnp").join(" ")}
```

A workerd that you run yourself is for files you trust. It has no limit on processor time and runs everything on one thread, so a file made to keep its reader busy, such as a crafted PDF, stops the whole server until you restart it. When people you don't trust can add files, leave out the Worker Loader (`loader`), and PDFs are then not read, or use CellB or Cloudflare, which stop such a reader. Its memory is limited: a loaded Worker that uses more than 512 MiB ends alone, and `loader: { memoryMb }` sets another limit.

### Deploy it to Cloudflare

```ts
import { cloudflareConfig } from "@statewalker/core.host.workerd";

const config = cloudflareConfig(catalog, {
  prefix: "notes",
  compatibilityDate: "2026-11-01",
});
// one wrangler configuration for the runtime's Worker, and one for each fragment's
```

The devkit's `buildCloudflare(prefix)` calls it, bundles each Worker and writes the files.

## Architecture

![One application on four hosts: Node and a browser tab with CellB, workerd, and Cloudflare; the catalog, the cells of core.host and the server parts are the same code, and each host brings what runs it and where its data is kept](../../docs/diagrams/core/hosts.svg)

On workerd and on CellB, one Worker holds everything:

```
  Worker ── fetch ──► edge ──► AppRuntimeDO ──► FragmentDO   one per runtime and fragment
                                    └─────────► ProfileDO    one per user
```

On Cloudflare each fragment with a server part has its own Worker, so that it can be deployed, limited and watched alone:

```
  runtime's Worker                         a fragment's Worker
  edge ──► AppRuntimeDO ──service binding──► FragmentDO
     ▲            │                              │
     │         ProfileDO                         │
     └─ RuntimeEntrypoint ◄──service binding─────┘
        access checks, events, jobs and questions, answered by AppRuntimeDO
```

When fragments are installed at run time, two of the classes become supervisors. They stay small and stable, and run the changing code beside them:

```
  AppRuntimeDO (supervisor) ──► the runtime, loaded once per set of installed fragments
  FragmentDO   (supervisor) ──► the fragment's server part, loaded from its archive
```

- **The Durable Object classes are shells.** Each gives its storage to a cell of `core.host` and forwards calls. No behaviour of the platform lives here.
- **Configuration is generated.** Workflows, Durable Objects and service bindings come from what the fragments declare, so adding a fragment to the catalog changes the deployment without a hand-written line.
- **The supervisor keeps what must not change with a fragment**: the caller's identity, access checks, the alarm and the erasing of data. A loaded server part reaches them by asking, and gets none of the Worker's secrets. A loaded runtime half gets only the two text variables the runtime reads, `AUTH_PUBLIC_KEY` and `RUNTIME_REMOVAL_DAYS`. On CellB, set the compatibility flag `nodejs_compat_do_not_populate_process_env` beside `nodejs_compat`: without it, CellB puts the Worker's variables, the signing key included, into the `process.env` that loaded code reads too. Of the host's objects, it reaches those of its own runtime and of the runtime's owner, never another user's. It still runs in the same Worker as the runtime, with everything the runtime's users do there, so install only fragments you trust.
- **A missing connection means no access.** A fragment that cannot reach its runtime to check a caller refuses the caller.

## Test

`pnpm test`:

- **The Worker's classes and the generated configurations**, on Node with stand-ins for Cloudflare's modules.
- **Workflows on a real `workerd serve`**: steps, sleeps and events, and a run that continues after workerd is stopped and started.
- **Isolation**: a fragment's Worker refuses another fragment's instance; a runtime cannot reach another's workflows; access is refused without the binding back.
- **The parts of the supervisors** that need no host. They run on workerd, CellB and in a browser tab in `devkit.app.node`'s tests.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 3 of 7: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.host`](../core.host), [`core.sdk`](../core.sdk).
- Used by: [`devkit.app.node`](../devkit.app.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
