---
description: "The configuration of an application's Worker on workerd, on CellB and on Cloudflare."
---

# core.host.workerd reference

The detail behind [`@statewalker/core.host.workerd`](../../packages/core.host.workerd/README.md). For fragments installed while the application runs, see [Loading fragments at run time](run-time-loading.md).

## `runtimeWorker(catalog, options?)`

| It gives | Is |
| --- | --- |
| `default` | The Worker's `fetch`: the [HTTP API](http-api.md) |
| `AppRuntimeDO`, `FragmentDO`, `ProfileDO` | The Durable Object classes of a runtime, a fragment's instance and a user's profile |
| `RuntimeEntrypoint` | What a fragment's own Worker calls on Cloudflare |
| `workflows` | One class per workflow of the catalog, by its export name |
| `ArchiveStoreDO`, `FragmentWorkflow`, `LoaderForward` | For fragments loaded at run time |

`workflows` is an object. A Worker needs each class as an export of its own, which the devkit's build generates.

`options.alarms` replaces where an object's alarm is set. It is for a host that runs these classes where alarms are not available, such as a facet.

## The Worker's variables and bindings

| Name | Is |
| --- | --- |
| `RUNTIME`, `FRAGMENT`, `PROFILE` | The Durable Object namespaces |
| `AUTH_PUBLIC_KEY`, `AUTH_SECRET_KEY` | The keys that check and sign session tokens |
| `LOADER` | A Worker Loader, when a fragment declares `bindings: { loader: true }`. A workerd run by yourself never stops a loaded Worker that keeps busy: see [Serve it with workerd](../../packages/core.host.workerd/README.md#serve-it-with-workerd) |
| `SHIPPED` | The application's [shipped files](core.sdk.md#shipped-files): a static assets binding, or a disk on workerd |
| `BIG_FILES` | The store of [big files](core.sdk.md#big-files): an R2 bucket |
| `SHIPPED_URL` | Where they are served instead, for a page that runs in the tab |
| `STORE` | The archive store, when fragments are installed at run time |
| `ADDRESSES` | The class `AddressesDO`, on a host with [public addresses](http-api.md#public-addresses) |

The other variables are in [the core.host reference](core.host.md#the-cells).

## `workerdConfig(options)`

It returns the text of a configuration for `workerd serve`. You write the file.

| Option | Meaning |
| --- | --- |
| `name` | The application's name. Changing it makes its data unreachable |
| `modules` | The Worker's files, `{ name, esModule }` or `{ name, wasm }`, beside the configuration |
| `compatibilityDate` | The Workers compatibility date |
| `address` | Where it listens, such as `127.0.0.1:8080` |
| `data` | The directory of its data |
| `durableObjects` | Its Durable Object classes. By default the runtime's three, `RUNTIME_DURABLE_OBJECTS`. Add `catalogObjects(catalog)` for fragments that bring their own, and `ARCHIVE_STORE_OBJECT` |
| `vars` | Its text variables |
| `workflows` | Its workflows: `catalogWorkflows(catalog)`, and `FRAGMENT_WORKFLOW` for loaded fragments |
| `network` | Which addresses it may call. Public ones only, by default |
| `loader` | Whether it has a Worker Loader. `{ memoryMb }` sets the most memory each Worker it loads may use, in MiB: 512 by default (`LOADED_WORKER_MEMORY_MB`), 0 for no limit. It needs workerd 1.20261217 or later |
| `shipped` | The folder of the application's [shipped files](core.sdk.md#shipped-files), bound read-only as `SHIPPED` |
| `bigFiles` | Whether the Worker has a store for [big files](core.sdk.md#big-files), bound as `BIG_FILES`, in `<data>/big-files` (`wantsBigFiles(catalog)` tells whether a fragment asks for one) |

| Result | Is |
| --- | --- |
| `capnp` | The configuration's text |
| `args(file)` | The arguments for `workerd`. They include `--experimental` when there are workflows or a loader |
| `disks` | The directories to create before the first start |

Workflows run on the engine that comes with workerd, and are stored in `<data>/workflows`. `checkWorkflows` refuses a name that workerd or Cloudflare does not accept, and a name or a binding used twice.

## CellB

CellB reads a wrangler configuration. `wranglerWorkflows(catalog)` gives its `workflows`, and `withWranglerObjects(catalog, config)` adds the fragments' Durable Object classes, each with a migration of its own.

## `cloudflareConfig(catalog, options)`

| Option | Meaning |
| --- | --- |
| `prefix` | The name of the runtime's Worker, and the start of the fragments' Worker names |
| `compatibilityDate` | The Workers compatibility date |
| `main` | The file each Worker starts from. `index.js` by default |
| `ships(id)` | Whether the application ships files for that fragment. Its Worker then binds the folder `shipped` beside its configuration as `SHIPPED`, and answers no request with them |
| `bucket` | The R2 bucket for [big files](core.sdk.md#big-files), which the account has to have. Without it, no Worker has a store for them |

It returns the configuration of the runtime's Worker and one for each fragment with a server part.

- A fragment's Worker is named `<prefix>-<fragment id>`, with dots turned into hyphens. Names have at most 63 characters.
- It has no public address. Only the runtime's Worker reaches it, over a service binding.
- It binds back to the runtime's Worker for access checks, events, jobs and questions to its runtime half. The runtime answers nothing else there. Without that binding, it refuses every caller.
- A fragment's workflows and its Worker Loader are declared on its own Worker only. A workflow's name starts with the prefix, because names are shared in a Cloudflare account. A fragment with workflows needs a server part.

### The first deployment

The Workers refer to each other, so the first deployment has three steps:

1. Deploy the runtime's Worker without its `services`.
2. Deploy each fragment's Worker.
3. Deploy the runtime's Worker again, as generated.

Later, deploy the runtime's Worker first and the fragments' after it. The keys are not in the generated files: set `AUTH_PUBLIC_KEY` and `AUTH_SECRET_KEY` with `wrangler secret put` on the runtime's Worker.

An application with supervisors is one Worker, and is deployed once with its own `wrangler.jsonc`.

## `fragmentWorker(fragment)`

The Worker of one fragment on Cloudflare: its `FragmentDO`, its `FragmentEntrypoint` and its `workflows`. It refuses to open an instance of another fragment.
