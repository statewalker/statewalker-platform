---
title: The server part
description: "A fragment's server part: its Durable Object, one per app runtime, its methods and what they get (ctx), its storage, alarm and reserved methods, keyed instances, the Workflows it starts, the fragments in the host release, and where it is placed."
---

# The server part

The server part is a fragment's state. It is the fragment's `server.ts`, run in a Durable Object
of its own, the **fragment instance**, one per app runtime, named `<user>/<app>/<fragment>`. It is
created on its first call, sleeps when idle and wakes with its storage where it left it. Its
methods are called only by its own fragment's adapters (and by its Workflows), always with an
envelope that names the caller. After this page you can write server methods, keep data in key-value
and SQLite storage, set an alarm, spread data over keyed instances, start long work as a Workflow,
and know what may change where the server part runs.

![The server parts lane zoomed: the fragment instance with its methods and caches, its storage and keyed instances under it, what a method gets as ctx, the reserved methods alarm, fetch, export and import, and the planned FragmentDO supervisor; its gateway calls it over RPC as the caller, it starts Workflows, its ./server code loads from the archive store](../diagrams/guide/02-server-part.svg)

*Level 2: zooms into the server parts lane of the [overview](01-architecture.md) (level 0).*

The human decided to keep the two halves apart: commands, views and adapters run in the app
runtime and reach the server part only through the fragment's gateway; the server part holds
data, caches, alarms and Workflows, and knows no view.

## Methods and their context

**Status: today** (`defineServer`, the context); `ServerOf` is a **prototype**.

A server part is an object of methods. Each method takes the context first, then the arguments
its gateway sends. From `fragments/org.statewalker.hello/src/server.ts`:

```ts
/** Its stored state: the count of greetings and the last name. */
const state = {
  count: s.integer({ default: 0 }),
  last: s.nullable(s.string(), { default: null }),
};

const methods = {
  greetings: ({ state }): Greetings => ({ count: state.get("count"), last: state.get("last") }),
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
  // …
} satisfies ServerOf<GreeterApi, typeof state>; // the gateway's methods, each with its context
// …
export const server = defineServer(methods, {
  state,
  workflows: { "greet-later": greetLater },
});
```

`satisfies ServerOf<GreeterApi, typeof state>` checks the methods against the gateway's interface
in `api.ts`: a renamed or retyped `greet` fails `tsc`, though `api.ts` imports nothing from
`server.ts`. Its second argument, the stored state the server part declares, types `ctx.state`
(below, "Stored state"). Other methods (`alarm`, `fetch`, methods keyed instances call) are
allowed beside them. A method may
answer one of its command's declared errors as data, `return failed("not-found", { job })`, as
hello's `greetingJob` does (a prototype, P5: the error crosses RPC as a value, not a throw).

The runtime half reaches these methods through its gateway, `adapter(Greeter, forward("greetings",
"greet", "greetLater", "greetingJob"))`. Arguments and results cross RPC and are cloned: plain
data only, no functions, no live objects.

What a method gets, `ServerContext` (`packages/core.kernel/src/fragment.ts`):

| Field | What it is |
| --- | --- |
| `state` | the stored state the server part declares, typed: `get`, `put`, `delete`, `map(name)` |
| `storage` | the instance's SQLite storage, for tables of the fragment's own (`storage.sql.exec`) |
| `envelope` | who the call is for: the principal the runtime verified, its teams and role |
| `access.check(uris)` | what that principal may do at each URI; drop what is `hidden` before answering |
| `emit(event)` | sends an event to the app runtime that called; `changed(Token, payload)` reloads views |
| `ask(op, args)` | asks the runtime half something only it knows (`f.answer`) |
| `alarm.set(at)` · `alarm.delete()` | the instance's one alarm; when it comes, the method `alarm` runs |
| `key` | undefined in the main instance; the key in a keyed instance |
| `instances` | the fragment's own instances: `main`, `get(key)`, `keys()`, `delete(key)` |
| `jobs.start(name, { title, params })` | starts one of its Workflows as a job of the caller's; its id |
| `workflows.<name>` | its Workflows through Cloudflare's instance API (`create`, `get`, `status`) |
| `files(spec)` · `watch(spec, onChange)` | a storage the host opened, and its outside changes |
| `appRuntime` | the app runtime that called |
| `loader` · `objects` | host bindings, only when the fragment declares them (`bindings`) |

`jobs` and `workflows` are undefined on a host that runs no Workflows, so a method says what it
cannot do there (`if (!jobs) throw new Error("This host runs no Workflows")`).

## Stored state

**Status: today.** A server part declares what it stores once, each key with a kernel schema
(`s.*`, from `@statewalker/core.kernel/schema`), and passes the declaration to `defineServer` and to
`ServerOf`, as hello does above. Its methods reach it as `ctx.state`:

- `state.get(key)` answers the stored value; a key never written reads its schema's `default`,
  typed without `undefined` (`s.integer({ default: 0 })` reads as a `number`), and without a
  default, `undefined`. A default is a copy: changing it stores nothing.
- `state.put(key, value)` checks the value with the key's own schema first (its
  `~standard.validate`): a mismatch throws, and nothing is stored. `state.delete(key)` forgets the
  key, which then reads its default again.
- Access is by `get` and `put`, never by properties: a value read and then changed is stored only
  by a `put`. Like the instance's storage, it is synchronous and atomic between awaits.
- A family of computed keys is declared as `s.map(schema)` and reached as `state.map(name)`:
  `get(sub)`, `put(sub, value)`, `delete(sub)` and `list(prefix?)`, each value stored as
  `<name>/<sub>`. From `fragments/org.statewalker.notes-export/src/server.ts`, the export each job
  made, by the job's id:

  ```ts
  const state = {
    exports: s.array(ExportSchema, { default: [] }),
    seq: s.integer({ default: 0 }),
    job: s.map(s.string()),
  };
  // …
  if (job) state.map("job").put(job, made.id);
  ```

- A helper that takes the context types it with the same declaration:
  `type Ctx = ServerContext<typeof state>`.
- A key may be declared with any synchronous Standard Schema instead of `s.*`, a Valibot schema
  among them (the ADR's amendment of 2026-12-21, "Standard Schema is the validation API"). Its own
  `validate` checks each `put`, and a `default` it carries (`v.optional(schema, 0)`) is what a key
  never written reads. `put` is synchronous, so an async schema is refused when the server part is
  defined (`defineServer` probes it with its default, and reads Valibot's `async` flag), and a
  `put` whose `validate` answers a Promise throws at once and stores nothing. From
  `apps/template/tests/standard-schema/fragment/server.ts`:

  ```ts
  const state = {
    name: v.nullable(v.pipe(v.string(), v.maxLength(10))),
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0, "Not negative")), 0),
    note: s.string({ maxLength: 5, default: "" }),
  };
  ```

  No host and no cell carries a validator of its own: the server part's Worker carries the
  checkers of the schemas it declares (`@cfworker/json-schema` for `s.*`, Valibot for Valibot).
- The declaration holds for the main instance and every keyed one, each with values of its own. It
  is the server part's own: not in `api.ts`, not in the manifest. Tooling reads it from the server
  definition (`stateDeclarationOf(server)`).

Each key is stored under its declared name as plain JSON. A schema change is additive: a new
optional field, a new key, a default. An incompatible change takes a new key name, since what an
instance stored before is read as it is (no versioning). A test seeds an instance with what it
stored before and checks it reads unchanged: `serverInstance(server, stored)` of
`@statewalker/core.app-runtime/testing` (`fragments/org.statewalker.tally/tests/stored-state.test.ts`).

## Tables and caches

**Status: today.** For more than values by key, the instance has SQLite: `ctx.storage` is its
database, and a fragment may create tables of its own (never touch the `kv` table, where `state`
lives). The search fragment opens a full-text index there. From
`fragments/org.statewalker.search/src/server.ts`:

```ts
const indexers = new WeakMap<object, Promise<Indexer>>();
function indexerOf(ctx: Ctx): Promise<Indexer> {
  let indexer = indexers.get(ctx.state);
  if (!indexer) {
    indexer = createSqliteIndexer({
      db: newDoSqliteDb(ctx.storage),
      providers: [newSqliteFullTextProvider()],
    });
```

That `WeakMap` is a **cache**: anything a module keeps while the instance is awake (an open index,
a parsed model) lives until the instance sleeps, and is rebuilt from storage on the next wake.
Keep in storage what must survive; keep in memory only what you can rebuild. Keying a cache by
`ctx.state` keeps it per instance: the same object while the instance is awake, a new one after a
purge, which drops the cache with it.

Storage belongs to the instance and to no one else: no other fragment reads it, and the purge of
an app runtime (after its removal window) drops every table.

## The caller and events

**Status: today.** The envelope names the caller of each call, so a server part holding data
derived from resources checks it: `await ctx.access.check(uris)` answers per URI, and the method
drops what the caller may not read (the runtime drops it again from what reaches the caller).

A server part knows no view. When its data changes it announces a typed change with
`emit(changed(GreetingsChanged, payload))`; its runtime half republishes it, and every open view
whose type lists the token in `on` reloads ([architecture overview](01-architecture.md), steps 6
and 7). An instance that learns something by itself, between calls (an alarm, a watched folder),
uses the same `emit`; fsm-process's alarm emits `RUNS_MOVED`, a plain event its runtime half hears
through `f.on`.

## Reserved methods: alarm, fetch, export, import

**Status: today.** Four method names have a meaning to the host:

- **`alarm(ctx)`** runs when the instance's alarm comes (`ctx.alarm.set(at)`), as the runtime's
  own work, even after the instance was evicted. From
  `fragments/org.statewalker.fsm-process/src/server.ts`:

  ```ts
  alarm: async (ctx) => {
    await (await engineOf(ctx)).wake();
    ctx.emit(RUNS_MOVED);
  },
  ```

- **`fetch(ctx, request)`** serves the fragment's own HTTP routes,
  `/runtimes/<user>/<app>/fragments/<id>/<path>`, once the runtime authorized the caller (read for
  `GET` and `HEAD`, write otherwise). The request is plain data (`ForwardedRequest`: method, path,
  query, headers, body), never the caller's token.
- **`export(ctx, { mounts })`** and **`import(ctx, data, { mounts })`** move the instance's data
  when an app runtime is exported or created from an export; the runtime walks every keyed
  instance too. From `fragments/system.files/src/server.ts`:

  ```ts
  export: async ({ files }, o: { mounts: (string | MountDeclaration)[] }) => {
    const out: FilesExport = {};
    for (const project of o.mounts) {
      const spec = ownStorage(project);
      if (!spec) continue;
  ```

**Migrations: planned.** The lifecycle ADR (statewalker-root, *fragment-lifecycle*, point 3) runs
a fragment's data migrations after its new code is installed and before it serves; the generic
supervisor of the ADR *generic-fragment-do-and-run-time-loaded-code* runs them on a new hash.
There is no migration hook yet: a fragment that changes the shape of its data reads both shapes.

## Keyed instances

**Status: today** (`ctx.instances`, `ctx.key`); `instancesOf` is a **prototype**.

![Keyed instances: fsm-process's runtime half calls its main instance, which keeps the run directory, the library and the key registry; each run lives in a keyed instance of its own, named <…>/fsm-process:<run>, with its own engine, storage and alarm](../diagrams/guide/02-keyed-instances.svg)

*Level 2: zooms into the server parts lane of the [overview](01-architecture.md) (level 0); its keyed instances.*

One instance per app runtime serialises every call to it. When a fragment's data splits into
independent pieces (a process run, a document), it puts each piece in a **keyed instance**: one
more Durable Object of the same fragment, `<user>/<app>/<fragment>:<key>`, with the same methods,
its own storage and its own alarm. A key is 1 to 128 characters without `/`, chosen by the
fragment.

The FSM process fragment keeps one per run. Its main instance holds the run directory and the
library, places a new run, and calls the run's own instance. From
`fragments/org.statewalker.fsm-process/src/runs.ts`:

```ts
/** The server methods of `run`'s own instance. */
export const runInstance = (ctx: ServerContext, run: string): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).get(run);
```

and in `fragments/org.statewalker.fsm-process/src/server.ts`, `start` in the main instance hands
the run over:

```ts
    if (ctx.key === undefined) {
      const run = host.nextRun();
      placeRun(ctx, run);
      return runInstance(ctx, run).start(who, process, params, run);
    }
```

`instancesOf<S>(ctx)` is `ctx.instances` typed with the fragment's own methods, so a call needs
no cast. The rules:

- **Only the fragment reaches them**: its runtime half (`f.instance(key).server`) and its own
  instances (`ctx.instances.get(key)`), never the edge, never another fragment.
- **The platform keeps the registry** in the main instance: a key is recorded on its first call;
  `ctx.instances.delete(key)` purges that instance. Removal, export and import walk the registry.
- **Each keyed instance has its own alarm**, which calls `alarm` there with `ctx.key` set.
- **Workflows and jobs stay the main instance's**: their steps call the main instance back.

## Workflows

**Status: today** (`defineServer(…, { workflows })`, `workflow(...)`, `ctx.jobs`, `workflowOf`), for a fragment
installed at run time too (statewalker/statewalker-root#983).

![A Workflow of the server part: the Hello view runs Greet later, its handler calls the Greeter gateway, the server part starts the Workflow greet-later as a job, which sleeps, then calls server.greet in a step; greet announces GreetingsChanged, and the step's log and progress reach the Jobs view](../diagrams/guide/02-workflow.svg)

*Level 2: zooms into the server parts and host services lanes of [one fragment in the lanes](01-architecture.md) (level 1); hello's Workflow.*

Work that outlives a request runs as a Workflow: Cloudflare's durable steps, run by the host's
engine (workerd's on workerd, CellB and the Node test host; Cloudflare's own in the cloud). The
server part declares its Workflows, starts them and is called back by them; commands start one
through an adapter method, never directly.

The short form, `workflow(fn)`, gets its payload, its steps and its own server methods, typed by
its argument's type, `WorkflowRun<Params, Server>`; its result is inferred. From
`fragments/org.statewalker.hello/src/server.ts`:

```ts
const greetLater = workflow(
  async ({
    payload: { name, seconds, greeting },
    step,
    server,
    job,
  }: WorkflowRun<GreetLaterParams, ServerOf<GreeterApi>>) => {
    await step.sleep("wait", seconds * 1000);
    const count = await step.do("greet", async () => {
      await job?.log(`Greeting ${name}`);
      const n = await server.greet(name);
      await job?.progress({ done: 1, total: 1 });
      return n;
    });
    return { message: `${greeting}, ${name}!`, count };
  },
);

export const server = defineServer(methods, {
  state,
  workflows: { "greet-later": greetLater },
});
```

**Workflows by value.** Code names a Workflow by its value, never by its name: a server method
starts it as a job of the caller's with `jobs.start(greetLater, …)`, its params typed by it, and
reaches its instances with `workflowOf(ctx, greetLater)`, whose `status().output` is typed by its
result:

```ts
  greetLater: async ({ jobs }, title: string, params: GreetLaterParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start(greetLater, { title, params });
  },
  greetingJob: async (ctx, job: string) => {
    const instance = await workflowOf(ctx, greetLater).get(job).catch(() => undefined);
    if (!instance) return failed("not-found", { job });
    const { status, output } = await instance.status(); // output: { message, count } | undefined
    // …
  },
```

The value is found by identity among those the server part declares; one it does not declare
throws. The key in `workflows: { … }` stays the Workflow's identity: the hosts derive its binding
and class from it, and its jobs and running instances store it. Renaming it orphans the running
ones, so each fragment's contract test records its Workflow names
(`fragment.bindings?.workflows?.map((w) => w.name)`).

**Upgrades.** A run of a fragment installed at run time finishes on the version it started with:
its completed steps are matched by name when it resumes, which only the same code guarantees. New
runs use the installed version. The server methods and runtime `steps` an old run calls are the
installed version's, so keep them compatible while runs are open.

The steps of the diagram:

1. The Hello view's action runs the command Greet later.
2. Its handler calls `ctx.get(Greeter).greetLater(title, params)`.
3. The gateway forwards it to the server part, as the caller.
4. `jobs.start(greetLater, …)` starts the Workflow and answers its id at once. The app runtime
   records the job in its job index (who started it, its title), so system.jobs lists, follows
   and cancels it, per member.
5. The Workflow sleeps (`step.sleep`): nothing runs and nothing is held while it waits.
6. Its step `greet` calls `server.greet(name)` on the main instance.
7. `greet` counts and announces `GreetingsChanged`: the Hello view reloads.
8. The step's `job.log` and `job.progress` reach the Jobs view.

Each completed step's result is stored, so a host that restarts while the Workflow sleeps runs it
again from its last completed step: the greeting is counted once. A cancel aborts the running
step (`job.signal`) and starts no other.

The long form is a `WorkflowEntrypoint` class with `run(event, step)`, its server methods reached
as `this.env.server(method, ...args)`; the class is its own handle, its params typed by its
generic and its result by its `run`. The notes export takes the notes a batch per step. From
`fragments/org.statewalker.notes-export/src/workflow.ts`:

```ts
export class ExportFlow extends WorkflowEntrypoint<ExportJobParams> {
  async run(event: WorkflowEvent<ExportJobParams>, step: WorkflowStep): Promise<ExportJobOutput> {
    // …
      const part = (await step.do(`batch-${from}`, async () => {
        const job = this.env.job;
        if (job?.signal.aborted) throw new JobCancelled(job.id);
        await job?.log(fill(texts.batch, { from: from + 1, to, total }));
        await job?.progress({ done: to, total });
        return notes.slice(from, to);
      })) as Note[];
```

Its server part declares it and starts it by value: `defineServer(methods, { workflows: { export:
ExportFlow } })` and `jobs.start(ExportFlow, { title, params })`. The build fragment does the same
(`fragments/org.statewalker.build/src/workflow.ts`, one build as a job, the active job kept per
build in its `state`).

## Fragments in the host release

**Status: today.** A fragment may declare Durable Object classes of its own
(`bindings.objects`), reached as `ctx.objects.<name>`, for state that is neither per runtime nor
per key. Only `system.agents` does, for the agent harness's objects. From
`fragments/system.agents/src/index.ts`:

```ts
  bindings: {
    objects: OBJECT_NAMES.map((name) => ({
      name,
      module: "@statewalker/system.agents/objects",
      export: EXPORTS[name],
    })),
  },
```

A class must be in the Worker when the host starts, so under the ADR
*generic-fragment-do-and-run-time-loaded-code* (point 7, **planned**) such a fragment ships in the
host release, compiled into the one Worker. A fragment loaded from the archive store may not
declare `bindings.objects`; it uses keyed instances instead.

## Placement

**Status: today** for the rule; the generic supervisor is **planned**.

![Placement: the same gateway call reaches the server part placed three ways: A, its own object, a FragmentDO supervisor running the code in a facet, the default; B, a facet of the app runtime's object, allowed; C, today, FragmentDO over FragmentCell with the code compiled into the host. Keyed instances are always objects of their own](../diagrams/guide/02-placement.svg)

*Level 2: zooms into the server parts lane of the [overview](01-architecture.md) (level 0); where the server part runs.*

Where a server part runs is placement, not API. **No fragment code may depend on where it
runs**: the gateway, the methods and their `ctx` are the same in every placement.

- **C, today.** Every host runs one `FragmentDO` class, a thin shell over the host-free
  `FragmentCell` (`packages/core.app-runtime/src/fragment-cell.ts`), with every fragment's code
  compiled into the Worker. On Cloudflare each fragment with a server part is a Worker of its own,
  reached through service bindings.
- **A, its own object, the default (planned).** One generic `FragmentDO` per host, the
  **fragment supervisor**, loads exactly one dynamic worker per object, code id
  `<fragment id>@<server hash>`, from the archive store, and runs it in a facet. The supervisor
  keeps what the platform owns: the alarm (a facet cannot set one), the envelope and access
  checks, the key registry and the purge. On a new hash it restarts the facet on the new code;
  the storage stays.
- **B, a facet of the app runtime's object (allowed).** Its own isolate and SQLite on the
  runtime's machine, about 0.3 ms a call on workerd, at the price of sharing the runtime's
  machine.

Keyed instances stay objects of their own in every placement: they exist to spread over
machines.

## Examples

- **The smallest server part: notes.** Three methods over two declared keys, no Workflow, no
  keyed instance, no alarm: the whole list of notes is one stored value, kept across the
  instance's sleep. From `fragments/org.statewalker.notes/src/server.ts`:

  ```ts
  const state = {
    notes: s.array(s.object({ id: s.string(), text: s.string(), at: s.number() }), { default: [] }),
    seq: s.integer({ default: 0 }),
  };

  const methods = {
    list: ({ state }): Note[] => state.get("notes"),
  ```

- **A long job as a Workflow: build.** `fragments/org.statewalker.build/src/workflow.ts` runs one
  builder over one project, one step per build task; a host that restarts mid-build runs it again
  from its last completed step, and the server part keeps the active job per build in its `state` (`active: s.map(s.string())`)
  (`fragments/org.statewalker.build/src/server.ts`). It still declares its Workflow class in the
  runtime half (`bindings.workflows`), the older form hello no longer needs.
- **One keyed instance per run: fsm-process**, above: the main instance keeps the directory, each
  run lives in its own Durable Object with its own alarm.

## The demo

The processes application runs fsm-process with one keyed instance per run:

```sh
pnpm --filter "@statewalker/processes.app^..." run build   # once, from the repository root
cd apps/processes && node scripts/run.ts serve              # then open http://127.0.0.1:8080/
```

Start two runs from the process library: each lives in its own instance, and the Runs view lists
both from the main instance's directory. hello's Greet later runs in `apps/template`
(`cd apps/template && node scripts/run.ts serve`): click Greet later, then follow the job in the
Jobs view; after ten seconds the count goes up. Restart the command while the job sleeps: it
resumes and greets once. Both pages served here (HTTP 200) on Node 22; the restart is what
`node scripts/run.ts node` checks in the cross-host scenario.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `defineServer(methods, { workflows })` | methods `(ctx, ...args)`; Workflows declared by name, reached by value | `packages/core.kernel/src/fragment.ts` | today |
| `ctx.jobs.start(Flow, …)`, `workflowOf(ctx, Flow)` | a Workflow by its value: a job, its instances; typed params and result | `packages/core.kernel/src/{jobs,workflows}.ts` | today |
| `ServerContext` | `state`, `storage`, `envelope`, `access`, `emit`, `ask`, `alarm`, `key`, `instances`, `jobs`, `workflows`, `files`, `watch`, `appRuntime`, `loader`, `objects` | `packages/core.kernel/src/fragment.ts` | today |
| `state`, `s.map`, `stateDeclarationOf` | typed stored state, declared with `defineServer(methods, { state })` | `packages/core.kernel/src/state.ts` | today |
| `ServerOf<Api>` | the server methods that answer a gateway's interface | `packages/core.kernel/src/fragment.ts` | prototype |
| `ALARM` (`alarm`) | the method an instance's alarm calls | `packages/core.kernel/src/fragment.ts` | today |
| `fetch(ctx, request)` | `ForwardedRequest` → `ForwardedResponse` | `packages/core.kernel/src/fragment.ts` | today |
| `export` · `import` | the instance's data in a runtime export | `packages/core.app-runtime/src/runtime-cell.ts` | today |
| `ServerInstances` | `main`, `get(key)`, `keys()`, `delete(key)` | `packages/core.kernel/src/fragment.ts` | today |
| `instancesOf<S>(ctx)` | `ctx.instances` typed with the fragment's methods | `packages/core.kernel/src/fragment.ts` | prototype |
| `instanceName(appRuntime, id, key?)` | `<app runtime>/<id>[:<key>]` | `packages/core.kernel/src/instances.ts` | today |
| `workflow(fn)` | `({ payload, step, server, job, event }) => result` | `packages/core.kernel/src/fragment.ts` | today |
| `WorkflowEntrypoint` | `run(event, step)`; `this.env.server`, `this.env.job` | `packages/core.kernel/src/workflows.ts` | today |
| `ServerJobs.start` | `(workflow, { title, params })` → the job's id | `packages/core.kernel/src/jobs.ts` | today |
| `JobHandle` | `progress`, `log`, `signal`, `waitOn` | `packages/core.kernel/src/jobs.ts` | today |
| `bindings.objects` | `[{ name, module, export }]` → `ctx.objects.<name>` | `packages/core.kernel/src/fragment.ts` | today; host release only (planned) |
| `FragmentDO` supervisor | one dynamic worker per object, run in a facet | ADR *generic-fragment-do-and-run-time-loaded-code* | planned |
| data migrations | run before new code serves | ADR *fragment-lifecycle* | planned |
