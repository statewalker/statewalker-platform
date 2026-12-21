---
title: Loading and catalogs
description: "Where a fragment's code comes from: an archive with a module per half, each built alone; the app runtime loading the runtime halves, the fragment's own Durable Object loading its server part in a facet, the page loading the client halves; the catalog and what it knows without loading code; install, upgrade and remove while the app runs; migrations; the small shared modules."
---

# Loading and catalogs

A fragment is written once and runs in three places: its runtime half in the app runtime, its
server part in its own Durable Object, its client half in the page. This page is about how each
half's code gets to its place. Today the code is compiled in: every host is built from a catalog
that imports each fragment's package, and adding a fragment to an app means building the host
again. The decision of 2026-12-20 (ADR generic-fragment-do-and-run-time-loaded-code) moves that
to run time: a fragment becomes an archive in a store, and the host loads its halves when an app
runtime installs it, with nothing rebuilt or redeployed. The fragment's source is the same either
way, which is why its halves are already built apart. After this page you know what each entry
of a fragment's package is for, what the catalog knows of a fragment without running it, and what
install, upgrade and remove do.

![The lanes of the overview zoomed into loading: an archive store holds a fragment's three modules, its runtime half, its server part and its client half; the app runtime's supervisor loads the runtime halves into one dynamic worker, each fragment instance's supervisor loads the server part into a facet, the page loads the client halves](../diagrams/guide/08-loading.svg)

*Level 2: zooms into the host services lane of the [overview](01-architecture.md) (level 0); the code loads.*

The diagram keeps the lanes of the [overview](01-architecture.md). The dashed boxes are planned: the app runtime's supervisor (`AppRuntimeDO`) with its one
dynamic worker, and the fragment instance's supervisor (`FragmentDO`) that runs the server part in
a facet; the archive store they load from is planned too. The three brown dotted arrows are loads,
one per half. Today the same three modules are imported when the host is built.

## A module per half, each built alone

**Status: today** for the entries; **Status: prototype** for building and pairing them apart
(`withServer`, `fragmentPackage`).

A fragment package exports each half as an entry of its own. From
`fragments/org.statewalker.hello/package.json`, its `exports` name `.` (the runtime half,
`src/index.ts`), `./api` (tokens and types, no code to run), `./server` (the server part,
`src/server.ts`) and `./client` (the client half). The rules that make loading possible:

- **No half imports another half.** `index.ts` imports `./api` and the kernel, never
  `./server.js`; `server.ts` imports `./api` and the kernel's server types. So each half is built
  into a module of its own, with every bare import (the kernel, other fragments' `api`) left
  external, to be given by the place that loads it.
- **The halves are paired by the catalog, not by an import.** The template's catalog does it
  with `withServer`. From `apps/template/catalog.ts`:

  ```ts
  // hello's halves are built apart (prototype P1): its runtime half, its server part, its version
  const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });

  export const catalog = newCatalog(
    [templateApp],
    [l10n, workbench, jobs, hello, l10nTexts, workbenchTexts, jobsTexts],
  );
  ```

  `withServer` also derives the fragment's Workflows from its server part
  (`defineServer(methods, { workflows })`), so a runtime half built alone needs nothing of them.
- **A version per fragment**, from its `package.json`. A host runs one version of each fragment
  id (ADR fragment-lifecycle, point 2).

## Archives, code ids and repository versions

**Status: planned** (ADR generic-fragment-do-and-run-time-loaded-code, points 1–5 and 8). The
archive's layout, manifest and signing are **in design** (root #965, #963, #211).

- **An archive** holds a fragment's id, its version, and a module and a content hash per half
  (server, runtime, client). The host's archive store keeps archives by fragment id and hash.
- **A code id** names the code a supervisor loads: `<fragment id>@<server hash>` for a server
  part (`org.statewalker.hello@3f9c…`), `runtime@<repository version>` for an app runtime's
  runtime halves.
- **A repository version** is the set of hashes an app runtime has installed. Install, upgrade
  and remove change it; nothing else does.
- **The shared modules are small.** They are built once per host release and hold only what a
  fragment imports: the kernel's declaration API and types. Host services reach a loaded half
  through its context, as stubs of its supervisor, never as copies inside each loaded module.
  The prototype measured why: on workerd every distinct code cost about 6 MB, mostly its own copy
  of a 646 KiB shared-modules map, and the host aborted between 751 and 850 distinct codes.

## Where each half is loaded

**Status: today** for compiled-in code on every host; **Status: planned** for the supervisors.

| Half | Loaded by | Into | Code id | Today |
| --- | --- | --- | --- | --- |
| runtime half | `AppRuntimeDO`, the runtime supervisor | one dynamic worker per app runtime | `runtime@<repository version>` | bundled with the app Worker |
| server part | `FragmentDO`, the fragment supervisor, one per instance | one facet of its object | `<fragment id>@<server hash>` | bundled (workerd, CellB); one Worker per fragment (Cloudflare) |
| client half | the page | an ES module per fragment, `fragments/<id>.js` | (the archive's client module) | built with the page |

**One dynamic worker per object** is a rule (point 4): it keeps every host inside Cloudflare's
limits by construction, so a local run cannot hide a breach. A `FragmentDO` keeps what the
platform owns (the alarm, the envelope and access checks, the key registry, the purge) and gives
its facet an env holding only what the fragment's manifest declares. On a new hash it stops the
facet and starts it on the new code; the storage stays. Instance names do not change:
`<app runtime>/<fragment id>[:<key>]` ([runtime and server over RPC](07-runtime-and-server-rpc.md)).

The page already loads client halves by name. The app runtime lists them; from
`packages/core.app-runtime/src/runtime-cell.ts`:

```ts
  /** The client halves of this runtime's fragments: what the page imports (scripts/build.ts). */
  clientModules() {
    return this.fragmentIds()
      .map((id) => this.#catalog.fragments.get(id))
      .flatMap((f) =>
        f?.client
          ? [{ id: f.id, module: `fragments/${f.id}.js`, components: f.client.components }]
          : [],
      );
  }
```

and the page's build makes one input per client half (`webInputs` in
`packages/devkit.app-shell.node/src/build.ts`), so a client half is a module of its own already.

Two kinds of code stay in the host release: a fragment that declares its own Durable Object
classes (`bindings.objects`; today only `system.agents`), since a class must be in the Worker when
the host starts, and the one generic Workflow class that forwards each run to its fragment's code
(point 6).

## The catalog: what is known without loading code

**Status: today** for `newCatalog`; **Status: prototype** for `declaredContributions`;
**Status: in design** for the manifest (root #963).

![Installing tally while the app runtime runs, in six steps: the owner asks through the edge, which checks the admin level (1); the install method reads the catalog as data, no code run, and resolves what tally requires (2); it assembles the new registry (3) and saves the configuration only if that holds (4); the runtime half loads from the archive store and its commands, view types and gateway join (5); the server part loads and its instance wakes on its first call (6)](../diagrams/guide/08-catalog.svg)

*Level 2: zooms into the catalog in the host services lane and the registry band of the [overview](01-architecture.md) (level 0); install as numbered steps.*

The catalog is what a host can run: its applications (each version), its features (named sets of
fragments) and its fragments. From `packages/core.kernel/src/catalog.ts`:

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

Today the catalog holds the fragments' modules themselves. Once fragments are archives, it must
answer from data what it answers now by holding code: which fragments an app runtime may install,
what each requires, what it adds to menus, to agents' tools and to MCP, which settings it has.
Two pieces lead there:

- **Contributions declared as data.** A fragment whose `contributes` is an array (not a function)
  can be read without running anything. From `packages/core.kernel/src/fragment.ts`:

  ```ts
  /** The contributions a fragment declared as data (`contributes: [...]`), read without running
   * anything: undefined for the function form (read only by running it against a link). */
  export function declaredContributions(fragment: {
    contributes?: unknown;
  }): readonly Contribution[] | undefined {
  ```

- **The manifest** (in design, root #963): a `fragment.json` that says what a fragment is
  without its code (id, version, kernel range, title, l10n, commands with their schemas and
  access, adapters provided and required, views, menus, keys, settings, change tokens, its halves
  and their bindings, supported hosts, content hashes), generated by the build from
  `defineFragment` and `api.ts`, never written by hand, with a test that fails when it drifts. The
  declaration research proposes producing it, and an `api.json` of the schemas in plain JSON (the
  kernel's `s.*` builders give JSON Schema as is), from `declaredContributions`. Its fields and
  its JSON Schema are the open question of that issue: this guide will follow its answer.

## Install, upgrade and remove while the app runs

**Status: today** for install, remove and upgrade among the fragments the host has;
**Status: planned** for fragments loaded from the store.

An app runtime's configuration is its application's version plus an overlay: fragments added,
fragments excluded, and the owner's consent per fragment. The runtime's methods change the
overlay and wake the fragments anew; none rebuilds the host. From
`packages/core.app-runtime/src/runtime-cell.ts`:

```ts
  install(id: string) {
    this.#known(id);
    this.#dropProposal(id);
    const config = structuredClone(this.config);
    if (config.consent?.[id] === "block")
      throw new AuthError(403, `"${id}" is blocked in ${config.id}`);
```

- **Install** adds a fragment the catalog has (or a feature: the fragments it includes), with
  the fragments it requires. Only the owner installs (ADR access-in-the-porcelain: install needs
  the admin level); an agent may propose an install (`proposeInstall`), and the owner's Ask
  answers it.
- **Remove** excludes it, refused while another fragment requires it. Its instances' data is
  kept by default, so a later install finds it again; `{ deleteData: true }` purges every instance
  it had, keyed ones too.
- **Upgrade** today moves an app runtime to the newest version of its application the host has
  (`upgrade()` returns `{ from, to }`). Per fragment, the lifecycle ADR (point 3) is: deactivate →
  swap the archive → run the migrations → activate; the previous archive is kept, and a rollback
  works only before a migration ran.

The site's *Why* page shows install while it runs: its demo's catalog offers tally and todos
without the template application including them (`site/lib/demos/composition-model.ts`), and its
"Add a feature while it runs" section installs one into a running app runtime and removes it.

## Lifecycle and migrations

**Status: planned** (ADR fragment-lifecycle, points 1–4; root #842 for versions and rollback).

A fragment's states are memberships of slots: installed, enabled, resolved (its requirements
met), and each aspect active or failed, on its own. Failures stay with their fragment: its
dependents become unresolved, the others carry on. An upgrade runs its migrations before the new
code serves:

1. the old version is deactivated (its views closed, its commands and menus gone from the
   registries), in reverse dependency order;
2. the archive is swapped: a new runtime repository version, a new server hash;
3. the migrations run: the Durable Object class migrations and the fragment's data migrations,
   before any call reaches the new code;
4. the new version is activated, in dependency order.

Migrations only go forward: Durable Object migrations are not reversible in general, so a
rollback after one would run old code on migrated data. Removing a class's data
(`deleted_classes`) needs an explicit confirmation. The kernel has no migration API yet: today a
fragment's code changes only with a rebuild of its host.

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
  `./server` entry, the way a loader will (`withServer`), while the other fragments are still
  single modules:

  ```ts
  const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
  ```

- **A fragment read as data.** hello declares its contributions as an array, so
  `declaredContributions` lists them without running it
  (`fragments/org.statewalker.hello/tests/contract.test.ts` checks the kinds). Every fragment
  declares them so: the function form (`contributes: (f) => [...]`) is removed
  (statewalker/statewalker-root#1014).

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
| `withServer(runtime, server, { version })` | pairs the halves | `packages/core.kernel/src/fragment.ts` | prototype |
| `fragmentPackage(dir)` | pairs a package's entries (tests) | `packages/core.host.node/src/testing.ts` | prototype |
| `newCatalog(applications, fragments)` | what a host can run | `packages/core.kernel/src/catalog.ts` | today |
| `declaredContributions(fragment)` | contributions read without running | `packages/core.kernel/src/fragment.ts` | prototype |
| `install`, `remove`, `upgrade`, `proposeInstall` | change the overlay | `packages/core.app-runtime/src/runtime-cell.ts` | today |
| `clientModules()` | the page's client halves | `packages/core.app-runtime/src/runtime-cell.ts` | today |
| archive, archive store | id, version, a module and hash per half | ADR generic-fragment-do, point 5 | planned |
| code id | `<fragment id>@<server hash>`, `runtime@<repository version>` | ADR generic-fragment-do, points 2–3 | planned |
| `AppRuntimeDO`, `FragmentDO` | the supervisors | ADR generic-fragment-do, points 2–3 | planned |
| `fragment.json`, `api.json` | the manifest | root #963 | in design |
