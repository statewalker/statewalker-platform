---
title: The fragment guide
description: "Every part of a StateWalker fragment and how the parts talk, from the whole picture down to each interface: server part, adapters, commands, views over A2UI, client components, RPC between the runtime half and the server part, loading and catalogs, tests and demos."
---

# The fragment guide

A fragment is the platform's unit of extension: one package with a contract (`api.ts`), a
runtime half that runs in the app runtime (`index.ts`), a server part that keeps its data in a
Durable Object (`server.ts`), and, only when it needs one, a client half for the page
(`client.ts`). This guide describes every one of those parts, their interfaces and how they talk,
from the whole picture down to the detail of each call. Each page has diagrams drawn in the same
lanes, code copied from real fragments, and a demo you can run.

Read the [legend](legend.md) first: it fixes the colours, glyphs, arrows, lanes and names every
diagram and page uses.

![Level 0: clients reach the edge, then the app runtime, whose view hub, commands and adapters sit over its registry; adapters call their fragment's server part over RPC as the caller; the server part keeps its storage, reaches its keyed instances and starts Workflows; code loads from the archive store](../diagrams/guide/l0-overview.svg)

## Status markers

The guide describes the platform as it is on the branch it ships with, and says how settled each
part is. Every section that describes an interface starts with one marker line:

| Marker | Means | How a writer checks |
| --- | --- | --- |
| **Status: today** | on `main` and used by fragments | `git grep <symbol> origin/main` finds it |
| **Status: prototype** | built and tested on this branch (`claude/gracious-bohr-rn79a2`), decided in principle, may still change before 0.1.0 | in `HEAD` but not in `origin/main` |
| **Status: planned** | decided (an ADR or an accepted research document), not built | named in the ADR, absent from the code |
| **Status: in design** | being designed; the section says what is known and links the design | no ADR yet |

On this branch the declaration API of the ADR *fragment-declaration-api* (statewalker-root) is a
prototype: `declare(ID)`, the kernel's schema API `s.*` (`@statewalker/core.kernel/schema`),
`forward(...)`, `ServerOf<Api>`, `contributes` as an array, the `./server` entry and
`withServer`. `command(Token, run, { menu })`, `fail`, `ctx.get` and change tokens are today.

## The pages

Each page follows the template in `docs/guide/WRITING.md`: a purpose paragraph, its diagrams,
the explanation, code from real files, examples, a demo with how to run it, and a reference
table. Its diagrams are named `docs/diagrams/guide/<NN>-<topic>.svg` and drawn by
`site/scripts/guide-diagrams/<NN>-<topic>.mjs`.

### 01 Architecture overview

The whole picture, then one fragment. What runs where (the five lanes), who may call whom (the
rules table of [the parts and how they talk](../architecture.md), restated with the guide's
names), and the life of one click end to end.

- **Diagrams:** `l0-overview.svg` (level 0, the whole picture), `l1-fragment.svg` (level 1, one
  fragment's parts in the same lanes), `01-one-click.svg` (one click as numbered steps across the
  lanes: action, command, adapter, RPC, storage, change, A2UI difference).
- **Code:** hello's four files side by side, by lane: `fragments/org.statewalker.hello/src/api.ts`,
  `index.ts`, `server.ts`, and the client half hello no longer needs.
- **Demo:** `apps/template` (greet, its count across a sleep, its view):
  `cd apps/template && node scripts/run.ts serve`; the site's *Elements* page runs two views of one
  object live.

### 02 The server part

The fragment's Durable Object: one per app runtime, named `<user>/<app>/<fragment>`, asleep when
idle. Its methods and their context (`ctx.kv`, `ctx.storage`, `ctx.envelope`, `ctx.access`,
`ctx.emit`, `ctx.ask`, `ctx.files`, `ctx.watch`), in-memory caches, the alarm, its HTTP `fetch`,
keyed instances (`ctx.instances.get(key)`, typed with `instancesOf<S>(ctx)`), Durable Object
classes of its own (`bindings.objects`), Workflows (`workflow(...)`, `ctx.jobs.start`,
`ctx.workflows`) and placement (its own Durable Object, or a facet).

- **Diagrams:** `02-server-part.svg` (the server lane zoomed: main instance, its context, storage,
  caches, alarm; keyed instances; Workflows in the host lane), `02-keyed-instances.svg`
  (fsm-process: the main instance's registry of runs, one keyed instance per run, its alarm),
  `02-workflow.svg` (greet-later: start as a job, sleep, a step calling `server.greet`, resume
  after a restart), `02-placement.svg` (the three placements, in the lanes).
- **Code:** `fragments/org.statewalker.hello/src/server.ts` (methods, `ServerOf<GreeterApi>`, the
  Workflow); `fragments/org.statewalker.fsm-process/src/server.ts` (keyed instances, `alarm`,
  `instancesOf`); `fragments/org.statewalker.notes/src/server.ts` (SQLite tables);
  `fragments/org.statewalker.build/src/server.ts` and `workflow.ts` (a long build as a Workflow).
- **Demo:** `apps/processes` (one keyed instance per run):
  `cd apps/processes && node scripts/run.ts serve`; hello's greet later in `apps/template`,
  followed in the Jobs view.

### 03 Adapters

The only way views and commands reach state. The fragment's own gateway
(`adapter(Token, forward(...))`, acting as the caller, checked by `ServerOf`), composing adapters
(`adapter(Token, (f) => impl)`), providers on handles (`provide(Token, { level, mime, create })`)
over the workspace tree (workspace, mounts, projects, resources; `workspace://`, `project://`,
`resource://`), resource views and renditions, extension points with many providers (natures and
builders), lookup by token (`ctx.get(Token)`, walking up the tree) and the typed changes an
adapter announces.

- **Diagrams:** `03-adapters.svg` (the adapters column zoomed: gateway, composing adapter,
  providers by level; the RPC out; the changes back), `03-workspace-tree.svg` (workspace, mounts,
  projects, resources as handles, where each provider sits, how `get` walks up),
  `03-resource-views.svg` (a resource view opened through providers: `resource+<view>://`, the
  rendition), `03-extension-points.svg` (natures and builders contributed by the build family).
- **Code:** hello's `adapter(Greeter, forward(...))`; `fragments/system.files/src/adapters.ts`
  (providers on mounts and resources); `fragments/org.statewalker.markdown` (a resource view);
  `fragments/org.statewalker.build` and `build-astro` (a nature and a builder).
- **Demo:** `apps/notes` (files, Markdown and PDF over one workspace):
  `cd apps/notes && node scripts/run.ts serve`.

### 04 Commands

One declaration per command, one API for people, agents, MCP and programs. The token in
`api.ts` (`command(key, { title, input, output, errors, access, expose })` from `declare(ID)`),
schemas in the kernel's `s.*` API, the handler (`command(Token, run, { menu })`), its context
(`ctx.get`, `ctx.setting`, `ctx.t`, `ctx.runtime.run`), menus and keys, exposures (agents as
tools, MCP, the JSON API with OpenAPI, HTTP routes), declared errors (`fail`, `invalid-input`,
`internal`, nested failures), access levels and the caller.

- **Diagrams:** `04-command.svg` (the commands column zoomed: token, schemas, handler, menu; the
  exposures arriving from the clients lane through the edge; the adapters it uses),
  `04-validation.svg` (where input, output and errors are checked, and what each client sees:
  `400`, `422`, `500`, MCP `isError`), `04-exposures.svg` (one command as a menu item, an agent
  tool, an MCP tool and an HTTP route).
- **Code:** hello's `api.ts` tokens and `index.ts` handlers; `fragments/org.statewalker.notes/src/commands.ts`;
  `fragments/system.files/src/commands.ts` (many commands, access levels);
  `packages/core.kernel/src/schema.ts` and `errors.ts` (the reference).
- **Transparent command calls: a placeholder.** Methods that make running a command as simple as
  calling a function are being designed (research 09, statewalker-root). Until it lands, this
  section says **Status: in design**, shows today's `ctx.runtime.run(Token, args)`, and links the
  design.
- **Demo:** the site's *Elements* page runs todos' `add` as a person and asks an agent to run it
  over MCP; `apps/template`'s greet from the page, an agent or `curl`.

### 05 Views and A2UI

The UI state lives in the app runtime, not in the page. View types (`viewType(...)` with `title`,
`icon`, `on`, `fields`, `data`, `load`, `components`, `actions`), view objects, the view hub,
surfaces as A2UI message streams, the base components (`column`, `row`, `text`, `field`, `list`,
`button`, `act`, `bind`, `image`), actions back from a client, the caller of `load` (the runtime)
and of an action (the connection's), typed changes that reload open objects, schema forms and
declarative view types.

- **Diagrams:** `05-views.svg` (the views column zoomed: view type, view objects, the hub, its
  subscribers in the clients lane), `05-a2ui-exchange.svg` (a surface's first message, a data
  update, an action, as numbered steps), `05-change-reload.svg` (a change token from the server
  part through the gateway to every view that declares it).
- **Code:** hello's `viewType(Hello, ...)`; `fragments/org.statewalker.notes/src/views.ts`;
  `fragments/system.jobs/src/views.ts` (a list that follows changes);
  `packages/core.kernel/src/a2ui.ts` (the components).
- **Demo:** the site's *Elements* page (two panes on one view object); `apps/template` in two
  tabs.

### 06 Client components

The client half, when the base A2UI components are not enough: React components on shadcn/ui
(`@statewalker/ui.view.shadcn` through webrun-views-react), registered by name, used by a view's
components; catalog components; client adapters and page work; why most fragments have none.

- **Diagrams:** `06-client-half.svg` (the clients lane zoomed: the page, its renderer, the
  component catalog, a fragment's `client.ts`; the A2UI arrow to the view hub unchanged).
- **Code:** `fragments/system.files/src/client.ts` (editors), the workbench's renderer in
  `packages-react/core.workbench.view-shadcn`; `packages/core.kernel/src/client-half.ts`.
- **Demo:** `apps/files` (the explorer and its editors): `cd apps/files && node scripts/run.ts serve`.

### 07 Runtime and server over RPC

How the two halves of one fragment talk. An adapter's call becomes an RPC to the server part with
an envelope naming the caller (`f.server` acts as the caller; `f.asRuntime().server` as the
runtime); arguments and results are cloned; the server part answers, announces events
(`ctx.emit`) and asks back (`ctx.ask`); the runtime stands in for sleeping instances lazily and
wakes one on its first call; placement changes nothing in the code.

- **Diagrams:** `07-rpc.svg` (the boundary between the runtime and server lanes zoomed: the
  gateway, the envelope, the clone, the answer, the events, `ctx.ask`), `07-caller.svg` (who
  acts as whom: a command's caller through the adapter, a view's `load` as the runtime, an action
  as the connection, `asRuntime()`), `07-wake.svg` (a lazy stand-in, the first call waking the
  instance, the second call direct).
- **Code:** hello's gateway and `ServerOf`; `packages/core.app-runtime/src/rpc.ts` and
  `fragment-cell.ts` (the reference); `packages/core.kernel/src/fragment.ts` (`forward`).
- **Demo:** `apps/template`'s greet across a sleep on workerd:
  `cd apps/template && node scripts/run.ts workerd`.

### 08 Loading and catalogs

How a fragment gets into an app runtime. Its package and two entries (`.`, the runtime half;
`./server`, the server part) built alone, its version from `package.json`, contributions read as
data (`declaredContributions`), archives by hash in the archive store, the host's catalog, a
runtime's repository version, the fragment supervisor (`FragmentDO`) loading a server part as a
dynamic worker in a facet, adding and removing fragments while an app runs, and the lifecycle.

- **Diagrams:** `08-loading.svg` (the host lane zoomed: catalog, archive store; the two load
  arrows into the runtime and server lanes), `08-catalog.svg` (a dynamic catalog: what is read
  from data without running code, what loads on install), `08-lifecycle.svg` (install, upgrade,
  remove: the registry's commit, the instances' migration).
- **Code:** `apps/template/catalog.ts` and `application.ts`; `withServer` and
  `fragmentPackage(dir)` (`packages/core.host.node/src/testing.ts`); hello's `package.json`
  entries; `packages/core.kernel/src/catalog.ts`.
- **Demo:** the site's *Why* page adds and removes the tally fragment live; `apps/assistant`'s catalog
  offers fragments to add while it runs.

### 09 Testing and demos

How a fragment is tested through its commands first, on every host, and shown: unit tests with
the test harness, a test application, the cross-host scenario, screenshots of views, and the
site's live demos.

- **Diagrams:** `09-test-harness.svg` (a test in the clients lane driving commands; the harness
  standing in for the edge and the host).
- **Code:** `fragments/org.statewalker.hello` tests; `apps/template/tests/hello.test.ts` and
  `scenario.test.ts`; `apps/template/scripts/run.ts`.
- **Demo:** `cd apps/template && node scripts/run.ts <host>` for node, workerd, cellb, bun, browser;
  `cd apps/template && node scripts/run.ts screenshots`.

## Drawing the diagrams

```sh
node site/scripts/guide-diagrams/index.mjs   # every guide diagram, into docs/diagrams/guide/
node site/scripts/diagrams.mjs               # the diagrams of "The parts and how they talk"
```

Both use the kit, `site/scripts/diagram-kit.mjs`. Commit the SVGs they write.
