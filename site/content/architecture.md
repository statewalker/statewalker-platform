---
title: Architecture
description: "How the StateWalker Platform is built on Durable Objects: the app runtime, one fragment instance per app runtime and fragment, the profile, their RPC and their storage, and what the platform does so that fragments hold only their feature's logic."
agentSummary: "The platform is built on Durable Objects: named objects, one live copy per name, each with its own SQLite storage, reached by RPC, asleep when idle and woken by the next call. That gives isolation, persistence and RPC. Every application runs on three classes: the app runtime (`<user>/<name>`, the hub: it loads the fragments, keeps their contributions in one registry and authorizes and runs every command), one fragment instance per app runtime and fragment with a server half (`<user>/<name>/<fragment id>`: its own storage, called only by its app runtime), and the profile (user settings, runtimes, vault). The edge is the one HTTP entry; it checks the caller's access token, a Biscuit capability its holder can narrow (an agent's is narrowed to its user's rights). Fragments never call each other's objects: they meet in the app runtime through typed tokens, ids of commands, adapters and views (a second meaning of token, unrelated to access). This is the plugin design of Visual Studio Code and Eclipse (small core, contributions, typed contracts) on objects that scale one by one. The platform does the heavy lifting (hosting, routing, storage, access, settings, languages, views, the page); a fragment holds only its feature's logic. Long-running work runs as jobs: Workflows a fragment starts through `ctx.jobs`, listed, followed and cancelled per member."
---

The platform is built on **Durable Objects**, the model Cloudflare introduced for Workers. A
Durable Object is an object with a name. Wherever it runs, there is one live copy per name. It
handles one call at a time, keeps its own SQLite storage, and other code reaches it by name over
RPC. It sleeps when idle and wakes on the next call, with its storage where it left it.

How a fragment's parts (its server part, adapters, views, commands and Workflows) sit on these
objects, and who may call whom, is drawn in [The parts and how they talk](/parts/).

That gives the platform three things at once: **isolation** (an object's storage is its own),
**persistence** (storage survives sleep, restarts and moves) and **RPC** (calls between objects,
whose arguments and results are cloned, never shared).

## Three kinds of object

Every application runs on three Durable Object classes, the same on every host:

| Object | Named | One per | Holds |
| --- | --- | --- | --- |
| **App runtime** | `<user>/<name>`, e.g. `alice/template` | runtime: a user's copy of an application, which they can share with members | its configuration (application, mounts, projects, members, path rules), its settings, the open views' state |
| **Fragment instance** | `<user>/<name>/<fragment id>` | fragment with a server half, per runtime | the fragment's own data: a key-value store and SQL tables |
| **Profile** | the user's (or team's) name | user | user settings, the user's runtimes, the vault (secrets, sealed by the user's page) |

The app runtime is the hub. On each wake it loads the application's fragments, runs their
contributions (commands, adapters, views, settings) into one registry, and serves every request:
the page's, an agent's, another program's. A **fragment instance** is created the first time its
fragment calls its server half, and only its own app runtime calls it.

Here is the template application in this tab again. It greets twice, lists the objects awake,
puts them all to sleep, and reads the count back.

```js cell
import { startTabHost } from "@site/lib/tab-host.ts";
import { CountGreetings, Greet } from "@statewalker/fragment.hello/api";

const host = await startTabHost();
const RT = "alice/template";
const run = (command, args = {}) => host.api("runtime", RT, "run", command.id, args);

await host.api("runtime", RT, "create", {
  id: RT,
  owner: "alice",
  application: "org.statewalker.app.template",
});
await run(Greet, { name: "Ada" });
await run(Greet, { name: "Bob" });
const before = host.awake();
await host.restart(); // every object sleeps; only storage is left
const asleep = host.awake();
const after = await run(CountGreetings);
const woken = host.awake();
display(html`<table>
  <thead><tr><th>Step</th><th>Objects awake</th></tr></thead>
  <tbody>
    <tr><td>after two greetings</td><td>${before.map((k) => html`<code>${k}</code><br>`)}</td></tr>
    <tr><td>after the sleep</td><td>${asleep.length ? asleep.join(", ") : "none"}</td></tr>
    <tr><td>after <code>greetings</code>: <code>${JSON.stringify(after)}</code></td><td>${woken.map((k) => html`<code>${k}</code><br>`)}</td></tr>
  </tbody>
</table>`);
```

The count survives because the hello fragment keeps it in its instance's storage. This is its
whole server half:

```ts src="fragments/org.statewalker.hello/src/server.ts"
```

The commands that call it run in the app runtime. Each reaches the server half only through the
fragment's adapter, `ctx.get(Greeter)`, which acts as the command's caller; the adapter's
`server.greet(name)` is an RPC call to the fragment's instance. `f.setting(…)` and `Views` are the
platform's, answered by the runtime itself:

```ts src="fragments/org.statewalker.hello/src/index.ts"
```

## Who calls whom

- **The edge** is the one HTTP entry of every host (`@statewalker/core.app-runtime/edge`). It checks the
  caller's token, then calls the app runtime's `entry` (requests) or `admit` (live connections).
  Everything of a runtime is under `/runtimes/<user>/<name>/`: the JSON API, MCP, the OpenAPI
  description, commands exposed over HTTP, a fragment's own routes, the content of files.
- **The app runtime** authorizes each call, runs the command, and calls fragment instances
  (`invoke`) and the profile (settings, vault). It filters every reply by what the caller may read.
- **A fragment instance** calls only its app runtime, to check access to a URI or to emit an
  event. It never calls another fragment's instance.
- **The profile** calls nobody.

Fragments meet in the app runtime, not between objects. A fragment that needs another's feature
asks the workspace for a typed token, and the runtime answers with whatever fragment provides it
([Elements](/elements/#between-fragments)). Every call between objects goes through one RPC method,
`call(method, args)`, which checks the method against a fixed list of what the edge, other
objects, or a debug run may call (the edge's are `entry` and `admit`) ([`rpc.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/rpc.ts)).

## What the platform does, so fragments don't

| The platform | Where |
| --- | --- |
| Hosting: the same Worker on every host | `core.host.*`, `core.app-runtime` |
| Routing: one prefix per runtime, the JSON API, MCP, OpenAPI, HTTP routes | `core.app-runtime/edge`, the app runtime |
| Storage: each object's SQLite; files through mounts (a directory, OPFS, S3, SQLite) | `core.app-runtime`, `system.files`, `system.s3` |
| Access: Biscuit tokens, roles, path rules, agents narrowed to their user | `core.app-runtime/access`, the app runtime |
| Settings: project, mount, workspace, user, application, fragment default | the app runtime, the profile |
| Languages: every text by key, translations in sidecar fragments | `system.l10n` |
| Views: view objects, their A2UI surfaces, one hub per runtime | the app runtime, `core.kernel/a2ui` |
| The page: workbench, docking, dialogs, notifications | `core.workbench.view-shadcn`, `system.workbench` |

A fragment holds its feature: its contract (tokens), its commands and adapters, its view types,
and its server half's data. The hello fragment is about 200 lines of source and runs on six
hosts.

## A plugin design that scales

This is the shape of the plugin platforms people know, such as Visual Studio Code and Eclipse:
a small core, features as plugins, contributions that other plugins list and use, and contracts
between plugins as typed interfaces. What changes is underneath. A plugin's state lives in a
Durable Object of its own, per user and application. So the platform scales by object, as Durable
Objects do, and the same plugin runs wherever the objects can run.

On Cloudflare, each fragment with a server half becomes a Worker of its own, which the runtime's
Worker reaches through a service binding. On every other host, one Worker holds all three classes.

## The packages

The core is a fixed list: what every application needs and no fragment can provide.

| Package | Is |
| --- | --- |
| [`core.kernel`](/modules/core/core.kernel/) | the model: fragments, tokens, the registry, the workspace, A2UI |
| [`core.app-runtime`](/modules/core/core.app-runtime/) | the three Durable Objects, their RPC, the view hub; Biscuit tokens and the authorizer (`./access`); the one HTTP entry: sign-in, the token check, MCP, WebSockets (`./edge`) |
| [`core.host.node`](/modules/core/core.host.node/), [`core.host.workerd`](/modules/core/core.host.workerd/), [`core.host.browser`](/modules/core/core.host.browser/) | one host seam per runtime |
| [`core.page.browser`](/modules/core/core.page.browser/) | the page's runtime, without React |
| [`core.workbench.view-shadcn`](/modules/core/core.workbench.view-shadcn/), [`core.ui.view-shadcn`](/modules/core/core.ui.view-shadcn/) | the page's renderer and its shadcn/ui kit |

Everything else is a fragment ([Modules](/modules/)).

## Long-running work

Some work outlives a request: a build, an import, an agent's long task. It runs as a job: a
Workflow, Cloudflare's durable steps, that a fragment declares and starts through the platform
(statewalker-root ADR `2026-12-18-jobs-as-workflows`). Each completed step's result is stored, so a
job resumes from its last step after the host restarts; workerd's Workflows engine runs it on
workerd, on CellB (Node, Bun, a browser tab) and in the Node test host, and Cloudflare runs the
same code on its own.

A fragment's server half starts one with `ctx.jobs.start(Flow, { title, params })` (the Workflow by its value) and gets its id
at once. The app runtime keeps the job index (who started it, an agent's mark, its status), and
the job reports its progress and log lines from inside a step (`this.env.job`), kept in the
fragment's own instance. The [jobs fragment](/modules/fragments/system.jobs/) gives people, agents
and MCP their commands and views: each member sees the jobs they started (an admin all of them),
follows their progress and log, cancels them (a waiting job at once, a running step through its
abort signal), and is notified when one ends. The template's
[greeting later](/modules/fragments/org.statewalker.hello/) is the smallest example. The
[notes export](/modules/fragments/org.statewalker.notes-export/) is a fuller one: it exports the
notes in batches, one step per batch, and a restart while it runs does not repeat a batch.

A job can also be the runtime's own work, started by no member: the
[wiki](/modules/fragments/org.statewalker.wiki/) re-indexes a wiki in the background when its pages
change. Its runtime half hears the change stream (`Fragment.start`) and starts the job without a
caller, so only admins see it; each step asks the runtime half, which alone reaches the projects'
files, and waits for its answer as an event. What the index holds is still filtered per caller
when someone searches.

A step can also call the runtime half and have its answer at once: `this.env.runtime(name,
...args)` runs the fragment's `steps[name]` on the app runtime's workspace, told which job it serves,
with its starter's access (as long as they are a member), and a step a restart cut runs again. The [build fragment](/modules/fragments/org.statewalker.build/)
runs every build that way, one step per build task: a build cut by a restart goes on from the
last task it finished, shows in its starter's Jobs, and Clean cancels it.

A fragment whose long work is its own rather than a Workflow lists it in the same views: the
[FSM process fragment](/modules/fragments/org.statewalker.fsm-process/) provides its runs to the
job index (`Jobs.provide`), so a member sees, follows and cancels their process runs there too,
under the same rules.

Next: [where it runs](/runs-everywhere/).
