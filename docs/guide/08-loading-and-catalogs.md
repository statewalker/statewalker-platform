---
description: "Where a fragment's code comes from: an archive with a module per half, each built alone; the app runtime loading the runtime halves, the fragment's own Durable Object loading its server part in a facet, the page loading the client halves; the catalog and what it knows without loading code; install, upgrade and remove while the app runs; migrations; the small shared modules."
---

# Loading and catalogs

A fragment is written once and runs in three places: its runtime half in the app runtime, its
server part in its own Durable Object, its client half in the page. This page is about how each
half's code gets there.

There are two ways. The code can be compiled in: the host is built from a catalog that imports
each fragment's package. Or a host with a Worker Loader can load it at run time: the fragment is built into an
archive, and the host loads its halves when an app runtime installs it, with nothing rebuilt
([Loading fragments at run time](../reference/run-time-loading.md)). The source is the same
either way.

After this page you know what each entry of a fragment's package is for, what the catalog knows
of a fragment without running it, and what install, upgrade and remove do.

![The lanes of the overview zoomed into loading: an archive store holds a fragment's three modules, its runtime half, its server part and its client half; the app runtime's supervisor loads the runtime halves into one dynamic worker, each fragment instance's supervisor loads the server part into a facet, the page loads the client halves](../diagrams/guide/08-loading.svg)

*Level 2: zooms into the host services lane of the [overview](01-architecture.md) (level 0); the code loads.*

The diagram keeps the lanes of the [overview](01-architecture.md). The three brown dotted arrows
are loads, one per half: the app runtime's supervisor loads the runtime halves into one Worker, a
fragment instance's supervisor loads its server part into a facet, and the page loads the client
halves. In an application built with all its fragments, the same three modules are imported when
the host is built.

## A module per half, each built alone

**Status: today.**

A fragment package exports each half as an entry of its own. From
`fragments/org.statewalker.hello/package.json`, its `exports` name `.` (the runtime half,
`src/index.ts`), `./api` (tokens and types, no code to run), `./server` (the server part,
`src/server.ts`). A fragment with a client half exports `./client` too, as
`fragments/org.statewalker.markdown/package.json` does. The rules that make loading possible:

- **No half imports another half.** `index.ts` imports `./api` and core.sdk, never
  `./server.js`; `server.ts` imports `./api` and core.sdk's server types. So each half is built
  into a module of its own, with every bare import (core.sdk, other fragments' `api`) left
  external, to be given by the place that loads it.
- **The halves are paired by the catalog, not by an import.** The template's catalog does it
  with `withServer`. From `apps/template/catalog.ts`:

  ```ts
  // hello's halves are built apart: its runtime half, its server part, its version
  const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
  // so are the help's
  const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

  export const catalog = newCatalog(
    [templateApp],
    [
      l10n,
      workbench,
      help,
      jobs,
      members,
      hello,
      l10nTexts,
      workbenchTexts,
      helpTexts,
      jobsTexts,
      membersTexts,
    ],
  );
  ```

  `withServer` also derives the fragment's Workflows from its server part
  (`defineServer(methods, { workflows })`), so a runtime half built alone needs nothing of them.
- **A version per fragment**, from its `package.json`. A host runs one version of each fragment
  id.

## Archives, code ids and repository versions

**Status: today.** [Loading fragments at run time](../reference/run-time-loading.md) has the steps,
the hosts that support it and the configuration.

- **An archive** holds a fragment's id, its version, a module per half (server, runtime, client)
  and the client half's styles, described by its `fragment.json`. The host's archive store keeps
  archives by fragment id and hash.
- **A code id** names the code a supervisor loads: `<fragment id>@<server hash>` for a server
  part (`org.statewalker.hello@3f9c…`), and one per repository version for an app runtime's
  runtime halves.
- **A repository version** is the set of archives an app runtime has installed. Install, upgrade
  and remove change it; nothing else does.
- **The shared modules** are what a fragment may import: the core packages and the `/api` entries
  of the `system.*` fragments. The host provides them, so an archive never carries a copy. It
  carries the `/api` of any other fragment it uses.

## Where each half is loaded

**Status: today.**

| Half | Loaded by | Into | In an application built with it |
| --- | --- | --- | --- |
| runtime half | the runtime supervisor | one Worker per app runtime | bundled with the app Worker |
| server part | the fragment supervisor, one per instance | one facet of its object | bundled (workerd, CellB); one Worker per fragment (Cloudflare) |
| client half | the page | an ES module per fragment, `fragments/<id>.js`; an installed archive's, `archives/<id>/<hash>.js` | built with the page; an archive's, when the page starts |

A supervisor keeps what the platform owns (the alarm, the envelope and access checks, the list of
keyed instances, erasing the data) and gives the facet only what the archive declares. On a new
hash it stops the facet and starts it on the new code; the storage stays. Instance names do not
change: `<app runtime>/<fragment id>[:<key>]`
([runtime and server over RPC](07-runtime-and-server-rpc.md)).

The page loads client halves by name. The app runtime lists them; from
`packages/core.host/src/runtime-cell.ts`:

```ts
  /** The client halves of this runtime's fragments: what the page imports. A compiled-in
   * fragment's is a file of the page's build (devkit build.ts); an installed archive's is read with
   * `clientHalf`, at an address that names its hash, so an upgrade changes it. */
  async clientModules(): Promise<ClientModuleInfo[]> {
    const fragments = this.fragmentIds()
      .map((id) => this.#catalog.fragments.get(id))
      .filter((f) => f?.client);
    return Promise.all(
      fragments.map(async (fragment) => {
        const { id, client } = fragment as AnyFragment;
        const components = client?.components ?? [];
        const { hash, styles } = await this.#clientHashes(id);
        return hash
          ? {
              id,
              module: `archives/${id}/${hash}.js`,
              hash,
              ...(styles ? { styles } : {}),
              components,
            }
          : { id, module: `fragments/${id}.js`, components };
      }),
    );
  }
```

and the page's build makes one input per client half (`webInputs` in
`packages/devkit.app.node/src/build.ts`), so a client half is a module of its own already.

An installed archive's client half is not in that build. Its address names the hash of its code, and
the page reads it with the public method `clientHalf(id, hash)`, which gives only what the runtime
has installed. The page checks the hash, links the imports to its own shared modules and runs it, for
the runtime's owner and only when the application was built with `installedClients`
([loading fragments at run time](../reference/run-time-loading.md#views-of-installed-fragments)).

Two kinds of code stay in the host: a fragment that declares its own Durable Object classes
(`bindings.objects`; `system.agents` does), since a class must be in the Worker when the host
starts, and the one generic Workflow class that forwards each run to its fragment's code.

## The catalog: what is known without loading code

**Status: today.**

![Installing tally while the app runtime runs, in six steps: the owner asks through the edge, which checks the admin level (1); the install method reads the catalog as data, no code run, and resolves what tally requires (2); it assembles the new registry (3) and saves the configuration only if that holds (4); the runtime half loads from the archive store and its commands, view types and gateway join (5); the server part loads and its instance wakes on its first call (6)](../diagrams/guide/08-catalog.svg)

*Level 2: zooms into the catalog in the host services lane and the registry band of the [overview](01-architecture.md) (level 0); install as numbered steps.*

The catalog is what a host can run: its applications (each version), its features (named sets of
fragments) and its fragments. From `packages/core.sdk/src/catalog.ts`:

```ts
export interface Catalog {
  /** The newest version of each application. */
  applications: Map<string, Application>;
  /** Every version of each application, by "<id>@<version>". */
  releases: Map<string, Application>;
  features: Map<string, Feature>;
  fragments: Map<string, AnyFragment>;
}
```

Two things let a host answer from data, without running a fragment:

- **Contributions declared as data.** `contributes` is an array, so its commands, views, menus and
  settings can be read without running anything. From `packages/core.sdk/src/fragment.ts`:

  ```ts
  /** The contributions a fragment declares (`contributes: [...]`), read without running anything. */
  export function declaredContributions(fragment: {
    contributes?: unknown;
  // …
  ```

- **The archive's `fragment.json`**: the fragment's id and version, what it requires, its commands
  with their access levels, its permissions, and each file's hash and remaining imports. The build
  writes it, never a person ([its fields](../reference/run-time-loading.md#the-manifest)).

**Status: planned.** An `api.json` beside it, with the schemas of the fragment's commands as plain
JSON.

## Install, upgrade and remove while the app runs

**Status: today.**

An app runtime's configuration is its application's version plus an overlay: fragments added,
fragments excluded, and the owner's consent per fragment. The runtime's methods change the
overlay and wake the fragments anew; none rebuilds the host. From
`packages/core.host/src/runtime-cell.ts`:

```ts
  async install(id: string | string[]) {
    if (Array.isArray(id)) return this.#installAll(id);
    // …
```

- **Install** adds a fragment the catalog or the archive store has (or a feature: the fragments it
  includes), with the fragments it requires. Only an owner installs (it needs the admin level); an
  agent may propose an install (`proposeInstall`), and the owner's Ask answers it.
- **Remove** excludes it, refused while another fragment requires it. Its instances' data is
  kept by default, so a later install finds it again; `{ deleteData: true }` purges every instance
  it had, keyed ones too.
- **Upgrade** moves an app runtime to the newest version of its application the host has
  (`upgrade()` returns `{ from, to }`), or one installed fragment to another archive
  (`upgradeFragment(id, hash?)`). The fragment's data stays.

The site's *Why* page shows install while it runs: its demo's catalog offers tally and todos
without the template application including them (`site/lib/demos/composition-model.ts`), and its
"Add a feature while it runs" section installs one into a running app runtime and removes it.

## Lifecycle and migrations

**Status: today** for replacing the code; **Status: planned** for data migrations.

A change is applied whole or not at all: the new configuration is set aside, the supervisor loads
the new code, and the runtime then commits it. If a requirement is missing, the previous code comes
back and the install fails. An upgrade restarts the fragment's instances on the new code and keeps
their data; Workflows already running finish on the code they started with.

core.sdk has no migration API yet. Until it does, a server part reads what its older versions
stored: keep the old shape valid in `state`'s schemas, or convert it on the first read.

## Examples

- **A catalog that offers more than its application.** The *Why* page's demo puts tally and todos
  in the catalog of the template application, which does not start with them; `install` and
  `remove` are then the app runtime's own methods. From `site/lib/demos/composition-model.ts`:

  ```ts
  /** The fragments the reader may add: in the catalog, not in the application. */
  export const OPTIONAL = [
    { id: tally.id, title: "Tally", what: "a count with +1 and Reset" },
    { id: todos.id, title: "Todos", what: "a to-do list, also for agents" },
  ];
  ```

- **Halves paired by the catalog.** The same demo builds hello from its runtime half and its
  `./server` entry, the way a loader does (`withServer`):

  ```ts
  const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
  ```

- **A fragment read as data.** hello declares its contributions as an array, so
  `declaredContributions` lists them without running it
  (`fragments/org.statewalker.hello/tests/contract.test.ts` checks the kinds).

## The demo

Open the site's *Why* page, section "Add a feature while it runs": add tally, use it, remove it;
the lists under it are what the runtime says it runs. The same app runtime on CellB in Node:

```sh
pnpm --filter "@statewalker/template.app^..." run build   # once, from the repository root
cd apps/template && node scripts/run.ts serve              # then open http://127.0.0.1:8080/
```

Installing there needs a catalog that offers more than the application, as the *Why* page's does.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| package entries `.`, `./api`, `./server`, `./client` | a module per half | each fragment's `package.json` | today |
| `withServer(runtime, server, { version })` | pairs the halves | `packages/core.sdk/src/fragment.ts` | today |
| `fragmentPackage(dir)` | pairs a package's entries (tests) | `packages/core.host.node/src/testing.ts` | today |
| `newCatalog(applications, fragments)` | what a host can run | `packages/core.sdk/src/catalog.ts` | today |
| `declaredContributions(fragment)` | contributions read without running | `packages/core.sdk/src/fragment.ts` | today |
| `install`, `remove`, `upgrade`, `proposeInstall` | change the overlay | `packages/core.host/src/runtime-cell.ts` | today |
| `clientModules()`, `clientHalf()` | the page's client halves | `packages/core.host/src/runtime-cell.ts` | today |
| archive, archive store | id, version, a file per half and its styles | `packages/core.host/src/archive-store.ts` | today |
| code id | `<fragment id>@<server hash>` | `packages/core.host.workerd/src/fragment-supervisor.ts` | today |
| `runtimeSupervisor`, `runtimeWorker` | the supervisors | `packages/core.host.workerd/src/` | today |
| `fragment.json` | an archive's description | `packages/core.sdk/src/manifest.ts` | today |
| `api.json` | commands and schemas as JSON | not built | planned |
