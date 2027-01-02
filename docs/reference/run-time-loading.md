---
description: "Archives, the archive store, repository versions, supervisors, upgrades and running workflows."
---

# Loading fragments at run time

An application can be built with all its fragments. It can also install fragments while it runs, from archives that were built alone. This page describes the second way. It spans three packages: [`devkit.app.node`](../../packages/devkit.app.node/README.md) builds the archives, [`core.host`](../../packages/core.host/README.md) keeps them, and [`core.host.workerd`](../../packages/core.host.workerd/README.md) runs them.

It works on workerd, CellB on Node, CellB in a browser tab, and on Cloudflare as one Worker. The host needs a **Worker Loader**, which starts a Worker from code given at run time.

## From a folder to a running fragment

1. `buildFragmentArchive(folder, { shared, out })` bundles the fragment.
2. The owner uploads it to the runtime: `uploadArchive`.
3. The owner installs it: `install`. The runtime checks its requirements and asks for new code.
4. The supervisor loads the runtime again with the new fragment. Its data stays.
5. The fragment's commands answer.

People do this in the Fragments view, which finds fragments and what they need in [git repositories](fragment-repositories.md).

## Archives

An archive is a folder with `fragment.json` and the files it lists. Their names never change, so a git repository that keeps releases stores only what changed between two of them:

| File | Built from |
| --- | --- |
| `runtime.js` | `src/index.ts` |
| `server.js` | `src/server.ts`, when the package has a `./server` entry |
| `client.js` | The client half the definition declares |
| `client.css` | The styles of that client half |

The platform's modules are not bundled: the `@statewalker/core.*` packages and the `/api` entries of the `system.*` fragments. The archive imports them, and the host provides them from its **shared modules**, made by `buildSharedModules`. The build fails when a module is missing there. Everything else is bundled in, the `/api` of other fragments too, so an archive loads on a host that lacks them. The client half imports the modules the page shares, listed in `PAGE_SPECIFIERS`, and bundles the rest.

The code is minified. Classes keep their names, functions do not.

### The manifest

`fragment.json` says what the archive is, so that a host, a store or a person can decide about it without running it. Its schema is published as `@statewalker/core.sdk/fragment.schema.json`.

| Field | What it says |
| --- | --- |
| `manifestVersion` | `1`. A host refuses a version it does not know, and ignores fields it does not know |
| `id`, `version`, `package`, `title`, `description` | What the fragment is. A release needs a version other than `0.0.0` |
| `source` | The repository and the commit it was built from, in a release |
| `platform` | The range of `@statewalker/core.sdk` it needs |
| `requires` | The tokens it requires, each with its fragment and the range of that fragment |
| `hosts` | Where it runs: `node`, `workerd`, `cloudflare`, `browser` |
| `commands` | Each command's id, title, access level, and whether agents may run it |
| `permissions` | `enforced`: the bindings the host gives it. `declared`: its admin commands, those open to agents, and the network addresses it says it uses, which nothing enforces |
| `dataVersion` | Raised when older code cannot read the data this version writes |
| `files` | Each file's role, name, SHA-256, size and remaining imports |

Most of it is read from the definition and from `package.json`: a range is the one of the dependency on the fragment's package. The author adds what neither says, under `statewalker` in `package.json`, every field optional:

```json
{
  "statewalker": {
    "hosts": ["workerd", "cloudflare"],
    "network": ["https://api.example.org"],
    "dataVersion": 2,
    "requires": { "org.example.maps": "^1.2.0" }
  }
}
```

`requires` also takes a fragment that the definition requires no token of: it comes along at an install. [An application](fragment-repositories.md#applications) lists its fragments that way.

### Styles

`client.css` holds the Tailwind classes that the client half uses, so its views look the same in a page that was built without it. The page applies them inside that fragment's views alone, and in the menus and dialogs those open. They use the page's theme, so its brand and its dark theme apply.

- A stylesheet of your own goes in too, when `package.json` exports it as `./styles.css`. The page applies its rules everywhere, so start their selectors with a class of your own.
- What a component draws elsewhere with its own `createPortal` is outside its view, and gets none of these classes. The dialogs and menus of `@statewalker/core.ui.view-shadcn` take care of that.

### Releases

`buildFragmentArchive(folder, { release: true })` builds a release. It names the commit in `source`, and fails when files are not committed, when the version is `0.0.0` or when a range is not known. Without `release`, the archive is for development and may lack all of that.

`checkFragmentRelease(folder, dir)` checks one: it builds the archive again from the commit, which has to be checked out in `folder`, and fails when a field of `fragment.json` differs from the source or a file from its hash.

### The size limit

Each half that a Worker loads has its own limit, minified and not compressed. The build fails over it, and the archive store refuses the upload.

| Half | At most | Why |
| --- | --- | --- |
| `runtime` | 1 MB (`RUNTIME_CODE_LIMIT`) | It runs in the application's own object, with those of all the other fragments |
| `server` | 16 MB (`SERVER_CODE_LIMIT`) | It is a Worker of its own |
| `client` | None | The page loads it, not a Worker |

- Keep the `runtime` half small: declarations, access checks and calls to the server part. Libraries belong in the server part. When that is over its limit, split the fragment into several.
- A fragment without a server entry of its own has one module for both halves, so the limit of the `runtime` half holds.
- workerd and Cloudflare load no Worker over 64 MiB, and on Cloudflare a Worker has 128 MB of memory for its code and its work together.
- An upload is one call, which carries at most 32 MB: all halves together.
- `pnpm run archives` prints the sizes of this repository's fragments. The largest `runtime` half is `org.statewalker.javascript` (133 KB), the largest `server` half `org.statewalker.git` (3.9 MB).

`buildRepositoryArchives(folders)` builds many fragments against one set of shared modules.

### Built inside the platform

[`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment/README.md) makes the same archive from a project of a running application, with no Node tooling, on every host. It commits it to [a git repository of the project](fragment-repositories.md#builds-of-a-project) instead of writing a folder. Both follow one recipe, `@statewalker/core.sdk/archive`, and the same source gives the same `fragment.json` but for `source` and the hashes and sizes of the files. They differ in two ways:

- **The bundler.** Node's tooling uses Rolldown, the builder esbuild-wasm. Its modules are 1 to 6% larger, so an archive built by one and then the other is an upgrade.
- **Running the definition.** What a fragment's commands are is known only when its definition runs. Node's tooling imports it. The builder never runs it with the host's authority: it loads the built runtime half in a Worker of its own, with no bindings and no network, and asks what it declares. On a host with no Worker Loader it leaves out `commands`, `requires` and `permissions.declared`, and warns. The id and the client half's `source` are read from the text of `src/index.ts` and `src/api.ts`, where each has to be a plain string or a constant set to one.

## The archive store

`ArchiveStoreCell` keeps the archives of a host, by fragment and content. It checks each module against its hash on upload, and each half against [its size limit](#the-size-limit). A module is kept in parts of 250,000 characters, for a host allows 2 to 8 MB in one database row. It knows which runtimes use an archive, and refuses to remove one in use.

Archives built before manifests had a version (2026-12), whose files are named by their hashes, are still taken, and an archive of today's form upgrades them with the data kept. An older host refuses today's form: after going back to one, a runtime keeps its data, and its owner installs an archive of the earlier form.

An owner sees, installs and removes only the archives they uploaded.

`install` takes the newest version of a fragment (a release before its prereleases). `upgradeFragment(id, hash?)` moves to another one. `install` also takes a list, applied as one change.

## Repository versions

The set of archives a runtime has installed is its **repository version**, shown by `describe().repository`. It is empty when the runtime has only what it was built with. The runtime's code is loaded once per repository version.

A change is applied in this order: the new configuration is set aside, the supervisor loads the new code, and the runtime then commits the change. If it does not fit, for example because a requirement is missing, the previous code comes back, the archive is released and the install fails.

## Supervisors

`runtimeSupervisor(release)` replaces the runtime's Durable Object class with a small one that holds no runtime code. It loads the runtime's code and runs it in a **facet**: a part of the same object with a storage of its own, which can be restarted on new code. `release` is made by `buildRuntimeRelease`: the runtime, the modules fragments import and the runtime halves of the fragments built in. Their server parts are not in it, only the names of their methods: they run in objects of their own, from the Worker itself.

A runtime made before its application had a supervisor moves under it by itself. On the first call, the supervisor hands the facet what the runtime had stored, such as its settings and the people it is shared with, and then drops its own copy.

`runtimeWorker(catalog, { shared })` makes the fragment's Durable Object class a supervisor in the same way. An instance whose fragment came from an archive runs its server part in a facet; other instances run the code that was built in.

For the server part:

| The supervisor keeps | The facet has |
| --- | --- |
| Who calls, and the access checks | The fragment's code |
| The alarm | The fragment's state and tables |
| The list of keyed instances | What the archive declares, such as `LOADER` |
| Erasing the data | No secret, variable or other binding of the Worker |

The runtime half of an installed fragment is different. It runs in the same Worker as the runtime. Of the text variables of the host's Worker, that Worker has only those the runtime reads: `AUTH_PUBLIC_KEY`, `AUTH_ARRIVALS`, `AUTH_DEV`, `AUTH_OPEN`, `RUNTIME_REMOVAL_DAYS` and `PUBLIC_ORIGIN`. Of the host's objects, it reaches the fragment instances of this runtime, the profile of its owner and the archives of its owner, and is refused any other. In the host's list of applications it reaches its own entry, always as its owner's. Each runtime with installed fragments gets a Worker of its own.

Within its runtime, an installed fragment can do what the runtime can: read its files and data, and see the calls of the people who use it and act there as them. The tokens it sees hold at this runtime only: the edge narrows each caller's token to the runtime it calls, so an installed fragment cannot use one at another runtime. Install only fragments you trust as much as the application itself.

**On CellB, keep the variables out of `process.env`.** With `nodejs_compat`, CellB copies the Worker's text variables, `AUTH_SECRET_KEY` included, into the `process.env` of its process, and loaded code reads the same one. Set `nodejs_compat_do_not_populate_process_env` beside it, as in the configuration below, and don't pass the signing key in the environment of the CellB process.

An upgrade restarts the facet and keeps its data. So does removing the fragment and installing it again, unless its data was erased on removal.

### Servers where installing is off

workerd, Cloudflare and a browser tab keep loaded code apart from the machine. **CellB on Node or Bun does not**: code loaded there runs in the server's own process and can read its files and its environment. So on such a server nothing is installed until its operator allows it, by starting it with:

```sh
STATEWALKER_INSTALLS=on
```

Set it only where everyone who may install fragments, and everyone whose development builds run there, may also read everything on that server. `Fragments.installs` says where a host stands:

| `installs` | Means |
| --- | --- |
| `on` | Fragments can be installed |
| `off` | The operator has not allowed it. The commands and the Fragments view say so |
| `none` | The host loads no code (Node without a supervisor) |

When an operator turns it off again, a workspace that has installed fragments does not start until it is back on: its data stays as it is.

## Views of installed fragments

A view made of the standard components needs nothing more: the page draws it. A view with a React component of its own needs the archive's client half in the page. Turn it on in the application's build:

```ts
// scripts/build.ts
appBuilder({ root, catalog, fragmentFolder, runtimeRelease: { catalog: "catalog.ts" }, installedClients: true });
```

`buildWeb` then writes the page's shared modules: React, the platform's modules and its component library. When the page starts, it reads the client half of each installed fragment from the runtime, checks it and its styles against their hashes, links its imports to those modules and runs it. An address the runtime did not issue is refused.

**The code runs in the page with the session of the person signed in.** So it is off by default, and runs for the runtime's owner only. Everyone who may install fragments in a runtime can then act as its owner, in the owner's other runtimes too, and so can the code of a fragment already installed there. Turn it on only where you trust them all that much. The Fragments view tells the owner so before an install that brings such views, and a development build that has them for the first time is not taken before the owner agreed.

When a client half does not run, the page starts without it and shows the reason in place of its views: the application does not allow it, the person is not the owner, or the code failed to load. An import the page does not share is named there.

Limits:

- An installed or upgraded client half is loaded the next time the page is opened.
- An archive built before 2026-12-29 has no `client.css`: a Tailwind class that only it uses has no effect until it is built again.
- The `entries` of a client half, the fragment's `assets`, and the workers and WebAssembly files a library loads from beside itself are not in archives.

## Workflows of loaded fragments

A Worker's workflows are fixed when it is deployed. The fragments loaded later therefore share one: `FragmentWorkflow`, declared once in the host's configuration.

- **A workflow finishes on the code it started with.** An upgrade applies to those started after it.
- The server methods and runtime steps it calls are those of the installed version. Keep them compatible while old workflows run.
- If the archive a workflow needs is gone, the workflow and its job end with an error that says so.
- Without that declaration, a loaded server part has no `ctx.workflows` and no `ctx.jobs`.

## The host's configuration

```ts
// src/hosts/entry-workerd.ts
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.ts";
import release from "../../workerd/runtime-release.json";
import shared from "../../workerd/shared-modules.json";

const worker = runtimeWorker(catalog, { shared });
export const {
  FragmentDO,
  FragmentWorkflow,
  ProfileDO,
  ArchiveStoreDO,
  RuntimeEntrypoint,
  LoaderForward,
} = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);
export default worker.default;
```

- `runtime-release.json` holds the runtime's modules. `buildWorkerd` writes it when `appBuilder` has the option `runtimeRelease: { catalog }`.
- `shared-modules.json` holds the modules of the facets of server parts: the `modules` that `buildSharedModules` returns, `FACET_SPECIFIER` among them. Your build script writes it. Without `shared`, only the runtime halves of archives are loaded.

```jsonc
// wrangler.jsonc
{
  "name": "notes",
  "main": "workerd/worker-node.js",
  "compatibility_date": "2026-11-01",
  "compatibility_flags": ["nodejs_compat", "nodejs_compat_do_not_populate_process_env"],
  "worker_loaders": [{ "binding": "LOADER", "limits": { "memory_mb": 512 } }],
  "workflows": [
    { "binding": "FRAGMENT_WORKFLOW", "name": "fragment-workflow", "class_name": "FragmentWorkflow" }
  ],
  "durable_objects": {
    "bindings": [
      { "name": "RUNTIME", "class_name": "AppRuntimeDO" },
      { "name": "FRAGMENT", "class_name": "FragmentDO" },
      { "name": "PROFILE", "class_name": "ProfileDO" },
      { "name": "STORE", "class_name": "ArchiveStoreDO" }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["AppRuntimeDO", "FragmentDO", "ProfileDO", "ArchiveStoreDO"]
    }
  ]
}
```

## The memory limit

`limits.memory_mb` of the Worker Loader is the most memory that each Worker it loads may use, in MiB. A Worker over it ends alone, with the error `Worker has exceeded memory limit.`, and the next call loads it again. Without a limit, a fragment that uses too much memory can end the whole host process, and everyone's work with it.

- **512 is the platform's value.** The largest picture that text recognition accepts (40 million pixels) needs between 256 and 384. Ordinary PDFs and scans stay under 100, and 500 small fragments in one runtime take less.
- The limit is for each loaded Worker, not for all of them together: a reader of PDFs, each lane of text recognition and the application's runtime are Workers of their own. All instances of a fragment on a host share one.
- To change it, edit `memory_mb`. 0 means no limit. An application that ships a speech model for `org.statewalker.transcripts` needs 1024: the model takes about 600.
- It works on CellB on Node, and on workerd when the devkit runs it or `workerdConfig` gets the same number (`loader: { memoryMb }`). CellB on Bun and in a browser says that it applies none. Cloudflare gives every Worker 128 MB, whatever is written here.

## Costs

Measured with 500 small fragments installed as one change, on a container with four cores:

| Host | Memory | Restart |
| --- | --- | --- |
| workerd | 204 MB | 0.6 s |
| CellB in a browser tab | 504 MB, all of Chromium | 2.4 s |

workerd keeps each version of the runtime's code it has loaded, about 11 MB each. Install many fragments as one list, not one by one: 500 separate installs take about 5.5 GB.
