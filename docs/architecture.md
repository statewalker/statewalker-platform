---
title: The parts and how they talk
description: "How a StateWalker application is put together: each fragment's server part (a Durable Object or a facet), its adapters, its commands and its views, the Workflows its server part starts, and the rules for who may call whom, with diagrams."
---

# The parts and how they talk

A StateWalker application is a list of fragments, and every fragment is built from the same few
parts. Its **server part** is a Durable Object (or a facet of one) that keeps the fragment's data
and its in-memory caches. Its **adapters** are thin, typed objects in the app runtime that give
everyone else access to that data. Its **views** are objects in the app runtime that hold the
state of the user interface and send it to every connected page and agent as A2UI, and its
**commands** are the actions people, agents, MCP clients and programs run. Views and commands
use only adapters: they never reach a server part. Long work runs as **Workflows**, which the
server part starts and the host's engine runs. This page describes each part, the rules between
them, and where the code stands today.

## What this gives

The platform is an isomorphic execution environment for rich applications: features come to the
context, so people and AI agents never move their work from one application to another. The
parts below are what makes that hold: one workspace per user and application, fragments added to
it at run time, each fragment's data in a Durable Object of its own, and the same code on every
host.

![What the platform gives: people reach the app runtime over A2UI and AI agents over MCP, through the same commands and views; the app runtime, one Durable Object per user and app, holds your context (files, data, settings, members); each fragment provides run-time adapters that call its own Durable Object, with its own storage, over RPC; the same code runs in a browser tab, on a server, in a mesh of peers and on Cloudflare](diagrams/benefits.svg)

## The parts at a glance

![The parts of a StateWalker application and how they talk: clients reach the edge, then the app runtime, whose view objects and commands use adapters, which call the fragment's server part; the server part reaches its keyed instances and starts Workflows](diagrams/overview.svg)

## The rules, in one table

| Part | Lives in | Holds | May call | Is called by |
| --- | --- | --- | --- | --- |
| **Server part** | its own Durable Object, or a facet | the fragment's storage (SQL, key-value) and caches | its keyed instances, its Workflows, the runtime that called it (`ctx.access`, `ctx.emit`, `ctx.ask`) | its own fragment's adapters (and its runtime half), its Workflows |
| **Adapter** | the app runtime | nothing that must survive a sleep | its fragment's server part, other adapters | views, commands, other fragments' adapters |
| **Command** | the app runtime | nothing | adapters, other commands (`scope.runtime.run`) | pages, agents, MCP, the JSON API, HTTP routes, menus, view actions |
| **View object** | the app runtime (the view hub) | the runtime state of one open view | adapters, commands | the view hub, for its subscribed clients |
| **Workflow** | the host's Workflow engine | its completed steps | its fragment's server part (`env.server`), its runtime half (`env.runtime`) | its fragment's server part (`ctx.jobs`, `workflowOf(ctx, Flow)`) |
| **Client** | a page, an agent, an MCP client, a program | what it shows | the edge: commands, views (A2UI), the JSON API | nothing |

Two rules follow from the table. **A server part is reached only through its own fragment's
adapters**: no view, no command and no other fragment calls it, and one server part never calls
another fragment's server part. And **fragments meet only through adapters and commands**, found
in the runtime's registry by typed token, never by importing each other's code.

## A fragment, part by part

One fragment is one package. Its parts run in four places, and its contract, `api.ts`, is the
only file anyone else imports.

![Where each part of one fragment runs: React components in the page, view types, commands and adapters in the app runtime, server methods and storage in the server part, Workflows in the host's engine; api.ts is the contract they all share](diagrams/fragment-parts.svg)

| File | Part | Runs in |
| --- | --- | --- |
| `api.ts` | the contract: tokens (typed ids) of its commands, adapters, view types and changes, and their types | imported everywhere |
| `index.ts` | `defineFragment({ id, settings, requires, server, bindings, contributes })` | the app runtime (the catalog loads it) |
| `server.ts` | the server part: `defineServer({ method: (ctx, ...args) => … })` | the server part's Durable Object |
| `adapters.ts` | the adapters it provides at workspace, mount, project or resource level | the app runtime |
| `commands.ts` | its commands and menus | the app runtime |
| `views.ts` | its view types: `load`, `components` (A2UI), `actions` | the app runtime |
| `workflow.ts` | its Workflows (`WorkflowEntrypoint`), declared in `bindings.workflows` | the host's Workflow engine |
| `client.ts` | React components for its custom view parts, when the basic A2UI components are not enough | the page |

The [hello fragment](../fragments/org.statewalker.hello/README.md) has all of these but
`adapters.ts` (its commands and view still reach its server part directly, see
[Where the code stands today](#where-the-code-stands-today)); the
[markdown fragment](../fragments/org.statewalker.markdown/README.md) shows adapters. [Build a fragment](../site/content/build-a-fragment.md) walks
through writing one.

## The server part: persistence and caches

The server part is the fragment's state. It is a Durable Object named after its runtime and
fragment, `<user>/<app>/<fragment>`, created on its first call, asleep when idle and woken with
its storage where it left it. Its methods get a context, `ctx`, with:

- **storage**: `ctx.state` (its declared stored state) and `ctx.storage` (SQLite, for tables of
  its own), its own and no one else's;
- **in-memory caches**: anything the instance keeps while it is awake (an index, an open
  repository, a parsed model), rebuilt from storage after a wake;
- **the caller**: `ctx.envelope` names the principal the runtime verified, and `ctx.access.check`
  says what that principal may see at each URI, so an instance holding derived data (an index, a
  task list) drops what the caller may not read;
- **keyed instances**: `ctx.instances.get(key)` reaches one more Durable Object of the same
  fragment per key, `<user>/<app>/<fragment>:<key>`, for data that should spread over machines
  (one per FSM run, for example). The main instance keeps their registry, so purge, export and
  import walk them all;
- **jobs and Workflows**: `ctx.jobs.start(Flow, { title, params })` (the Workflow by its value) starts a Workflow as a job of
  the caller's (below);
- **an alarm**: `ctx.alarm.set(at)` wakes the instance and calls its `alarm` method;
- **files and watchers**: `ctx.files(spec)` and `ctx.watch(spec, onChange)` open a storage the
  host provides and watch it for outside changes;
- **events and questions back**: `ctx.emit(event)` tells the runtime half what the instance
  learnt by itself (a watched file changed), and `ctx.ask(op, args)` asks the runtime half
  something only it knows;
- **HTTP**: a `fetch` method serves the fragment's own routes,
  `/runtimes/<user>/<app>/fragments/<id>/…`, once the runtime has authorized the caller.

A fragment can also declare Durable Object classes of its own (`bindings.objects`), reached as
`ctx.objects.<name>`, for state that is neither per runtime nor per key.

Arguments and results of every call to a server part are cloned: plain data only, no functions,
no live objects.

## Adapters: thin, typed gateways

An adapter is an object a fragment provides at a level of the workspace tree (the workspace, a
mount, a project or a resource), under a typed token from its `api.ts`. Whoever needs it asks a
handle: `workspace.require(L10n)`, `resource.get(FileContent)`. The registry decides which
fragment answers, so the caller depends on the contract only.

Most adapters are **gateways to their fragment's server part**: a method of the adapter is one RPC
call to a server method, with the arguments checked and the result typed. They are mostly
stateless: whatever must survive a sleep belongs to the server part, because the app runtime
keeps no storage for a fragment's runtime half.

- **They carry the caller.** An adapter used for a caller calls its server part through
  `f.for(caller).server`, so the call's envelope names the principal and the server part can
  check what it answers. Calls through `f.server` are the runtime's own work.
- **They announce changes.** An adapter that changes data publishes a typed change, and relays
  the changes its server part reports by itself (`ctx.emit` heard through `f.on`) (see
  [Changes](#changes-how-views-hear-about-new-data)).
- **Some compute without a server part.** An adapter can be pure code over other fragments'
  adapters, in the runtime: the markdown fragment's `Outline` reads a note through `FileContent`
  and uses no server part.
- **The runtime has its own.** `Views`, `Settings`, `Access`, `Projects`, `Vault` and `Content`
  are the runtime's adapters, and `L10n` and `Workbench` come from core fragments. A view or a
  command uses them like any other: the rule is "adapters only", not "my fragment's adapters
  only".

## Commands: one API for people and agents

A command is an action with a typed token (its id, the types of its arguments and reply, its
access level, its exposure to agents and MCP, its HTTP route). The same command serves a button,
a menu, an AI agent (as a tool), an MCP client and a program calling the JSON API, always under
the caller's access: an agent never gets more than the member it acts for.

A command runs in the app runtime, with `scope` (the workspace, the caller, the runtime's own
methods), and does its work through adapters. It may run other commands
(`scope.runtime.run(Token, args)`).

## Views: runtime UI state, served as A2UI

A view type (`viewType({ type, fields, data, load, components, actions })`) describes a kind of
view object. A **view object** is one open view: it lives in the app runtime's view hub, holds
the runtime state of the user interface (its `data`, and the `fields` a person types into), and
is served as an A2UI surface to every connected client that may see it. One object can be shared
by every connection (`id: "hello"`), one per thing (`"editor:<uri>"`), one per member
(`params.user`) or one per browser tab (a connection view).

- **Opening.** A Show command calls `workspace.require(Views).open({ id, type, params })`; the
  hub loads the object and every subscribed client gets its surface.
- **Loading.** `load` fills `data` and `fields` from adapters.
- **Acting.** A button sends an action; the hub runs the type's `actions[name]`, which usually
  runs a command and updates the object.
- **Drawing.** `components` describes the view in A2UI (column, row, text, field, list, button…).
  A page draws those with its renderer; an agent reads the same surface. A fragment ships React
  components (`client.ts`) only for parts the basic components can't draw.

A view object knows nothing of any server part: it reads and writes through adapters, so a view
works the same wherever the server part runs.

## Changes: how views hear about new data

"Views use only adapters" needs a way for views to learn that data changed without knowing who
changed it. This is the typed change channel (a prototype in
[statewalker-platform#497](https://github.com/statewalker/statewalker-platform/pull/497)):

1. a fragment's `api.ts` declares a change token (`changeToken<{ id: string }>(…)`);
2. an adapter that changed data calls `workspace.publish(Change, detail)`; an adapter relays the
   changes its server part found by itself (`ctx.emit` → `f.on` → `publish`);
3. a view type lists the changes it shows (`on: [Change]`), and the hub reloads its open objects
   when one is published, then sends every subscriber the difference.

The diagram below follows one click on the Hello view's Greet button through every part, as it
runs once hello reaches its server part through an adapter (`greetings` here) and announces a
`Greeted` change.

![One click, end to end: an action from a page runs a command, which calls an adapter, which calls the server part with the caller; the adapter publishes a change; the view reloads from adapters; every subscriber gets the A2UI difference](diagrams/one-click.svg)

## Workflows: long work, started by the server part

Work that outlives a request (a build, an import, an agent's long task) runs as a Workflow:
Cloudflare's durable steps, run by the host's Workflow engine (workerd's engine on workerd, on
CellB and in the Node test host; Cloudflare's own in the cloud). A Workflow is its own entrypoint
class, declared in the fragment's `bindings.workflows`, not a part of the server part's Durable
Object.

- The server part **starts** it: `ctx.jobs.start(Flow, { title, params })` (the Workflow by its value) makes it a job of the
  caller's, which the [jobs fragment](../fragments/system.jobs/README.md) lists, follows and
  cancels per member; `workflowOf(ctx, Flow)` reaches the Workflow directly.
- Its steps **call back** into the server part (`this.env.server(method, ...args)`) or the
  runtime half (`this.env.runtime(name, ...args)`, for a Workflow started as a job), and report progress and log lines
  (`this.env.job`).
- Each completed step's result is stored, so after a restart the Workflow goes on from its last
  step.

Adapters never talk to a Workflow: they call a server method that starts one, and they read its
status through the server part.

## Where a server part runs

The server part's code does not say where it runs. The same fragment can be placed three ways,
and its adapters call it the same way in all three.

![Where a fragment's server part runs: its own Durable Object, a facet of the app runtime, or a facet of a supervisor Durable Object of its own](diagrams/placement.svg)

- **Its own Durable Object** is how every host runs fragments today: its own storage and CPU,
  one network call from the app runtime. On Cloudflare each fragment with a server part is a
  Worker of its own, reached through a service binding; on the other hosts one Worker holds every
  class.
- **A facet of the app runtime**: a Durable Object facet has its own isolate and SQLite but runs
  on the runtime's machine, so a call costs about 0.3 ms on workerd (about 1 ms on CellB). On
  workerd it also shares the runtime's thread, so it isolates but adds no CPU.
- **A facet of a supervisor of its own** (one Durable Object per fragment): its own machine and
  CPU for heavy or untrusted code, at the price of a network call.

Code loaded at run time (a fragment added without rebuilding the application) gets Durable Object
storage only as a facet, so such a fragment is placed the second or the third way. A facet
cannot set an alarm, so its supervisor keeps it. **Keyed instances** stay Durable Objects of their
own in every placement: they exist to spread over machines.

## Clients

A client is anything connected through the edge, which checks its Biscuit token: a page, an AI
agent, an MCP client or a program. Pages and agents subscribe to view objects and get their A2UI
surfaces; agents and MCP clients see the commands exposed to them as tools; programs call the
JSON API (described by OpenAPI) and a fragment's HTTP routes. Every client acts as a principal the
runtime knows, and every reply is filtered by what that principal may read.

## Where the code stands today

The parts above are in the code on `main`. Some of the rules are not yet followed everywhere:

- **Views and commands still call server parts directly** in several fragments: hello's view
  loads `f.server.greetings()` and its commands call `f.server.greet()`; the FSM process views
  call their server part through `serverOf(f, …)`. Moving them behind adapters is what "views use
  only adapters" asks.
- **The typed change channel is a prototype** (draft
  [statewalker-platform#497](https://github.com/statewalker/statewalker-platform/pull/497)). Today
  a fragment that changed data reloads the views it knows by name (`Views.reload(id)`).
- **Facets are an experiment**: fragments loaded at run time and one facet per fragment are
  measured in statewalker-root's research notes (statewalker-root#957); on CellB, replacing a
  facet's code needs cellb.dev#500. Workflows are fixed when the host starts, so a fragment
  loaded later needs one generic Workflow class.

## Read next

- [Architecture](../site/content/architecture.md): the three Durable Object
  classes, live in your tab.
- [Elements](../site/content/elements.md): fragments, tokens, the registry,
  handles and views, from the kernel's side.
- [Typed contracts between fragments](platform-architecture.md): the registry, lookups and
  contributions in depth.
- [Modules](modules.md): every package, fragment and application.
