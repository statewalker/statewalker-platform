---
title: Architecture
description: "How the StateWalker Platform is built on Durable Objects: the app runtime, one fragment instance per app runtime and fragment, the profile, their RPC and their storage, and what the platform does so that fragments hold only their feature's logic."
agentSummary: "The platform is built on Durable Objects: named objects, one live copy per name, each with its own SQLite storage, reached by RPC, asleep when idle and woken by the next call. That gives isolation, persistence and RPC. Every application runs on three classes: the app runtime (`<user>/<name>`, the hub: it loads the fragments, keeps their contributions in one registry and authorizes and runs every command), one fragment instance per app runtime and fragment with a server part (`<user>/<name>/<fragment id>`: its own storage, called only by its app runtime), and the profile (user settings, runtimes, vault). The edge is the one HTTP entry; it checks the caller's access token, a Biscuit capability its holder can narrow (an agent's is narrowed to its user's rights). Fragments never call each other's objects: they meet in the app runtime through typed tokens, ids of commands, adapters and views (a second meaning of token, unrelated to access). This is the plugin design of Visual Studio Code and Eclipse (small core, contributions, typed contracts) on objects that scale one by one. The platform does the heavy lifting (hosting, routing, storage, access, settings, languages, views, the page); a fragment holds only its feature's logic. Long-running work runs as jobs: Workflows a fragment starts through `ctx.jobs`, listed, followed and cancelled per member."
---

The platform is built on **Durable Objects**, the model Cloudflare introduced for Workers. A
Durable Object is an object with a name. Wherever it runs, there is one live copy per name. It
handles one call at a time, keeps its own SQLite storage, and other code reaches it by name over
RPC. It sleeps when idle and wakes on the next call, with its storage where it left it.

Durable Objects give the platform **isolation** (an object's storage is its own), **persistence**
(storage survives sleep, restarts and moves) and **RPC** (calls between objects, whose arguments and
results are cloned, never shared).

[The parts and how they talk](/parts/) shows how a fragment's parts sit on these objects, and who
may call whom.

## Three kinds of object

Every application runs on three Durable Object classes, the same on every host:

| Object | Named | One per | Holds |
| --- | --- | --- | --- |
| **App runtime** | `<user>/<name>`, e.g. `alice/template` | runtime: a user's copy of an application, which they can share with members | its configuration (application, mounts, projects, members, path rules), its settings, the open views' state |
| **Fragment instance** | `<user>/<name>/<fragment id>` | fragment with a server part, per runtime | the fragment's own data: a key-value store and SQL tables |
| **Profile** | the user's (or team's) name | user | user settings, the user's runtimes, the vault (secrets, sealed by the user's page) |

The app runtime is the hub. On each wake it loads the application's fragments, runs their
contributions (commands, adapters, views, settings) into one registry, and serves every request:
the page's, an agent's, another program's. A **fragment instance** is created the first time its
fragment calls its server part. Only its own app runtime and its own Workflows call it.

A host that installs fragments at run time has a fourth class, the archive store
([how](/reference/run-time-loading/)).

Here is the template application in this tab again. It greets twice, lists the objects awake,
puts them all to sleep, and reads the count back.

<div class="swp-live" style="--swp-live: 17rem; --swp-live-phone: 27rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show which objects are awake after each step, and that the count survived the sleep.</p></noscript>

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
const kinds = { runtime: "app runtime", profile: "profile", fragment: "fragment instance" };
const list = (keys) =>
  keys.length ? keys.map((k) => html`${kinds[k.split(":")[0]]} <code>${k}</code><br>`) : "none";
display(html`<table>
  <thead><tr><th>Step</th><th>Objects awake</th></tr></thead>
  <tbody>
    <tr><td>Ada and Bob are greeted</td><td>${list(before)}</td></tr>
    <tr><td>every object is put to sleep</td><td>${list(asleep)}</td></tr>
    <tr><td>the count is read: ${after.count} greetings, the last to ${after.last}</td><td>${list(woken)}</td></tr>
  </tbody>
</table>`);
```

</div>

The count survives because the hello fragment keeps it in its instance's storage. This is its
whole server part:

```ts src="fragments/org.statewalker.hello/src/server.ts"
```

The commands that call it run in the app runtime. Each reaches the server part only through the
fragment's adapter, `ctx.get(Greeter)`, which acts as the command's caller; the adapter forwards
`greet(name)` as an RPC call to the fragment's instance. `ctx.setting(…)` and `Views` are the
platform's, answered by the runtime itself:

```ts src="fragments/org.statewalker.hello/src/index.ts"
```

## Who calls whom

- **The edge** is the one HTTP entry of every host (`@statewalker/core.host/edge`). It checks the
  caller's token, then calls the app runtime's `entry` (requests) or `admit` (live connections).
  Everything of a runtime is under `/runtimes/<user>/<name>/`: the JSON API, MCP, the OpenAPI
  description, commands exposed over HTTP, a fragment's own routes, the content of files.
- **The app runtime** authorizes each call, runs the command, and calls fragment instances
  (`invoke`) and the profile (settings, vault). It filters every reply by what the caller may read.
- **A fragment instance** calls its app runtime (to check access to a URI, announce an event or
  start a job) and its own keyed instances, `<user>/<name>/<fragment id>:<key>`. It never calls
  another fragment's instance.
- **The profile** calls nobody.

Fragments meet in the app runtime, not between objects. A fragment that needs another's feature
asks the workspace for a typed token, and the runtime answers with whatever fragment provides it
([Elements](/elements/#between-fragments)). Every call between objects goes through one RPC method,
`call(method, args)`. It checks the method against a fixed list of who may call what
([`rpc.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.host/src/rpc.ts)).

## What the platform does, so fragments don't

| The platform | Where |
| --- | --- |
| Hosting: the same Worker on every host | `core.host.*`, `core.host` |
| Routing: one prefix per runtime, the JSON API, MCP, OpenAPI, HTTP routes | `core.host/edge`, the app runtime |
| Storage: each object's SQLite; files through mounts (a directory, OPFS, S3, SQLite) | `core.host`, `system.files`, `system.s3` |
| Access: Biscuit tokens, roles, path rules, agents narrowed to their user | `core.sdk/access`, the app runtime |
| Settings: project, mount, workspace, user, application, feature, fragment default | the app runtime, the profile |
| Languages: every text by key, translations in sidecar fragments | `system.l10n` |
| Views: view objects, their A2UI surfaces, one hub per runtime | the app runtime, `core.sdk/a2ui` |
| The page: workbench, docking, dialogs, notifications | `core.shell.browser`, `system.workbench` |

A fragment holds its feature: its contract (tokens), its commands and adapters, its view types,
and its server part's data. The hello fragment is about 250 lines of code and runs on six
hosts.

## A plugin design that scales

This is the design of plugin platforms such as Visual Studio Code and Eclipse: a small core,
features as plugins, contributions that other plugins list and use, and typed contracts between
plugins. Here a plugin's state lives in a Durable Object of its own, per user and application. So the platform scales by object, as Durable
Objects do, and the same plugin runs wherever the objects can run.

On Cloudflare, each fragment with a server part becomes a Worker of its own, which the runtime's
Worker reaches through a service binding. On every other host, one Worker holds all three classes.

## The packages

The core is a fixed list: what every application needs and no fragment can provide.

| Package | Is |
| --- | --- |
| [`core.sdk`](/modules/core/core.sdk/) | the model: fragments, tokens, the registry, the workspace, A2UI; Biscuit tokens and the authorizer (`./access`); the storages a host can open (`./files`) |
| [`core.host`](/modules/core/core.host/) | the three Durable Objects, their RPC, the view hub; the one HTTP entry: sign-in, the token check, MCP, WebSockets (`./edge`) |
| [`core.host.node`](/modules/core/core.host.node/), [`core.host.workerd`](/modules/core/core.host.workerd/), [`core.host.browser`](/modules/core/core.host.browser/) | one host seam per runtime |
| [`core.shell.browser`](/modules/core/core.shell.browser/), [`core.ui.view-shadcn`](/modules/core/core.ui.view-shadcn/) | the page: its connection to the runtime, its workbench, and the shadcn/ui kit |

Everything else is a fragment ([Modules](/modules/)).

## Long-running work

Some work outlives a request: a build, an import, an agent's long task. It runs as a **job**. A job
is a Workflow, Cloudflare's model of durable steps, that a fragment declares and starts. The result
of each completed step is stored, so after a restart the job goes on from its last step.

The same code runs on every host. Cloudflare uses its own Workflows engine; the other hosts use
workerd's.

A fragment's server part starts one with `ctx.jobs.start(Flow, { title, params })` and gets its id
at once. The app runtime keeps the list of jobs: who started each one, whether an agent did, and its
status. A step reports progress and log lines through `this.env.job`; they are kept in the
fragment's own instance.

The [jobs fragment](/modules/fragments/system.jobs/) shows jobs to people, agents and MCP. Each
member sees the jobs they started, and an admin sees all of them. They can follow a job's progress
and log, cancel it, and are notified when it ends. A waiting job stops at once; a running step is
told through its abort signal. The template's
[greeting later](/modules/fragments/org.statewalker.hello/) is the smallest example. The
[notes export](/modules/fragments/org.statewalker.notes-export/) is a fuller one: it exports the
notes in batches, one step per batch, and a restart while it runs does not repeat a batch.

A job can also be the runtime's own work, started by no member. The
[wiki](/modules/fragments/org.statewalker.wiki/) re-indexes its pages in the background when they
change. Only admins see that job. What the index holds is still filtered per caller when someone
searches.

A step can also run code in the app runtime: `this.env.runtime(name, ...args)` calls the fragment's
`steps[name]`, with the access of the member who started the job, as long as they are still a
member. A step cut by a restart runs again. The
[build fragment](/modules/fragments/org.statewalker.build/) runs every build that way, one step per
build task. A build cut by a restart goes on from the last task it finished, shows in its starter's
Jobs, and Clean cancels it.

A fragment whose long work is its own rather than a Workflow lists it in the same views: the
[FSM process fragment](/modules/fragments/org.statewalker.fsm-process/) provides its runs to the
job index (`Jobs.provide`), so a member sees, follows and cancels their process runs there too,
under the same rules.

Next: [where it runs](/runs-everywhere/).
