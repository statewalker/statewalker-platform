---
name: add-server-part
description: Add or extend the server part of a StateWalker platform fragment (its Durable Object, the package's ./server entry): methods checked by ServerOf<Api, typeof state>, stored state declared with s.* schemas (state.get/put, s.map) or SQLite tables, changes announced with emit(changed(...)), declared errors as failed(), Workflows started as jobs, keyed instances (instancesOf), the alarm. Use when a fragment needs state that survives a sleep, long work, or one instance per computation.
---

# Add to the server part

The **server part** is the fragment's Durable Object, one per app runtime (`<user>/<app>/<fragment>`), asleep when idle: `src/server.ts`, the package's `./server` entry, built and loaded apart from the runtime half. It holds the fragment's state, its keyed instances and its Workflows. It knows no command and no view: its runtime half reaches it only through the fragment's gateway adapter (`add-adapter`, A), as the call's caller, and it announces what changed. The guide's pages are `docs/guide/02-server-part.md` and `docs/guide/07-runtime-and-server-rpc.md`; the rules are `docs/guide/10-for-agents.md`. Models: `.claude/skills/create-fragment/template/src/server.ts` (stored state, a change, declared errors), `fragments/org.statewalker.hello/src/server.ts` (a Workflow as a job), `fragments/org.statewalker.fsm-process/src/{server,runs}.ts` (keyed instances, the alarm), `fragments/org.statewalker.search/src/server.ts` (SQLite tables of its own, a cache).

Pick the branches the work needs; every one starts at step 1.

## 1. A method behind the gateway

1. **Red.** A test through a command that ends in the method, on the test application (`create-fragment`, [TESTING.md](../create-fragment/TESTING.md)): its result, and what survives `app.sleep()`. Done when it fails on the missing behaviour.

2. **The interface** in `src/api.ts`: the method in the gateway's interface (`add-adapter`, A1), answering a promise of cloneable data, `| Failed<code, data>` when it may answer a declared error. Add its name to `forward(...)` in `src/index.ts`. Done when `tsc` names the method missing in `server.ts`.

3. **The method** in `src/server.ts`. It takes the context first, then the arguments the gateway sends; the object is checked against the interface. From the template:

   ```ts
   const methods = {
     list: (ctx) => ({ items: itemsOf(ctx) }),
     add: (ctx, url: string, title: string) => {
       const items = itemsOf(ctx);
       if (items.some((b) => b.url === url)) return failed("exists", { url });
       return save(ctx, [...items, { url, title }]);
     },
     // …
   } satisfies ServerOf<BookmarksApi, typeof state>; // checked against the gateway's interface in api.ts

   export const server = defineServer(methods, { state });
   ```

   - `server.ts` imports `api.ts` (tokens, types) and the kernel, never the runtime half; the runtime half imports `server.ts` with `import type` only, or not at all.
   - **Declared errors as data:** `return failed(code, data)`, the code declared in the command's `errors`. A thrown error crosses RPC as a message alone: its caller gets `internal`. `via` (or a handler's `isFailed`) turns the answer into `fail(Token, code, data)`.
   - **Who asks:** `ctx.envelope` names the caller the runtime verified. Data derived from resources is filtered: `await ctx.access.check(uris)` answers per URI, drop what is `hidden`.
   - Arguments and results are cloned: plain data, no functions, no class instances.

   Done when step 1's test passes.

## 2. State

- **Declared state** (`docs/guide/02-server-part.md`, "Stored state"): each key once, with a kernel schema (`s.*` from `@statewalker/core.kernel/schema`), given to `defineServer(methods, { state })` and to `ServerOf<Api, typeof state>`; a helper's context is `ServerContext<typeof state>`. From the template:

  ```ts
  const state = {
    items: s.array(s.object({ url: s.string(), title: s.string() }), { default: [] }),
  };
  type Ctx = ServerContext<typeof state>;

  const itemsOf = ({ state }: Ctx): Bookmark[] => state.get("items");
  ```

  - `state.get(key)` reads the schema's `default` for a key never written (typed without `undefined`); `state.put(key, value)` checks the value with the key's own schema (`~standard.validate`) and throws on a mismatch, storing nothing; `state.delete(key)`. Never mutate a value read without a `put`.
  - A key may also be a synchronous Standard Schema of a library, Valibot's among them (`count: v.optional(v.pipe(v.number(), v.integer()), 0)`): its own `validate` checks each `put`, and its `default` is read for a key never written. An async schema is refused by `defineServer`; nothing installs a validator, so the Worker carries the checkers of the schemas declared (`apps/template/tests/standard-schema/`).
  - Computed keys are a family: `events: s.map(s.array(Event))`, then `state.map("events").get(sub)`, `.put(sub, v)`, `.delete(sub)`, `.list(prefix?)`, stored as `events/<sub>`.
  - **Schema changes are additive**: a new optional field, a new key, a default. An incompatible change takes a new key name: what an instance stored is read as it is, with no versioning.
  - A fragment moving existing keys keeps their names and JSON values. Its test seeds what an instance stored before and reads it: `serverInstance(server, { items: [...] })` from `@statewalker/core.app-runtime/testing` (`fragments/org.statewalker.tally/tests/stored-state.test.ts`).

- **SQLite tables of its own**: `ctx.storage.sql.exec(query, ...bindings)`, never the `kv` table, where `state` lives (search opens its full-text index there: `newDoSqliteDb(ctx.storage)` in `fragments/org.statewalker.search/src/server.ts`).
- **Caches** are module-level, keyed by `ctx.state` (a `WeakMap`: one object while the instance is awake, a new one after its purge), and rebuilt on the next wake: keep in memory only what storage can rebuild (`fragments/org.statewalker.search/src/server.ts`, `indexerOf`).

Done when the test shows the state after `app.sleep()`.

## 3. Announce changes

A server part tells open views to reload with a change token of `api.ts` (`change<T>("<what>-changed")` from `declare(ID)`), emitted on every change:

```ts
function save({ state, emit }: Ctx, items: Bookmark[]): BookmarkList {
  state.put("items", items);
  emit(changed(BookmarksChanged, { items }));
  return { items };
}
```

The runtime half republishes it; every open view whose type lists the token in `on` reloads (`add-view`). The payload is cloneable. Done when a view test shows a change made by another caller (a command run elsewhere, a Workflow).

## 4. Long work: a Workflow

Work that outlives a request (minutes, a host restart in between) is a Workflow of the server part, started as a job of the caller's, followed and cancelled through system.jobs. Never a job in the runtime half. From `fragments/org.statewalker.hello/src/server.ts`:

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

Name it by its value, never by its name: `jobs.start(greetLater, …)` (params typed by it) and `workflowOf(ctx, greetLater)` (its instances, `status().output` typed by its result):

```ts
  greetLater: async ({ jobs }, title: string, params: GreetLaterParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start(greetLater, { title, params });
  },
  greetingJob: async (ctx, job: string) => {
    const instance = await workflowOf(ctx, greetLater).get(job).catch(() => undefined);
    if (!instance) return failed("not-found", { job });
    const { status, output } = await instance.status();
    // …
  },
```

- Type the short form's argument as `WorkflowRun<Params, ServerOf<Api>>`: its result is inferred into the handle. A `WorkflowEntrypoint<Params>` class is its own handle too.
- A command starts it through the gateway (`ctx.get(Greeter).greetLater(title, params)`), with a title from `ctx.t`.
- Each `step.do` result is stored: a restarted host runs on from the last completed step, so a step must be safe to run again. Its steps reach the server part as `server.<method>`; one that needs the workspace calls the runtime half's `steps` (`create-fragment`, "Rules").
- `ctx.jobs` is undefined, and `workflowOf` throws, on a host without Workflows: say so in an error, as above. A value the server part does not declare throws too.
- The key in `workflows: { … }` is the Workflow's identity (its host binding, and the name its jobs and running instances store): never rename it. The contract test records the names, `expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["greet-later"])`, so a rename fails it.

Done when a test starts it, follows it with `GetJob`/`ListJobs` (system.jobs) or the fragment's own status command to `complete`, and checks its effect, as `fragments/org.statewalker.hello/tests/app.test.ts` does.

## 5. One instance per computation: keyed instances

When the data splits into independent pieces (a run, a document), each piece lives in a keyed instance: the same methods, its own storage and alarm, `<…>/<fragment>:<key>` (1 to 128 characters, no `/`). From `fragments/org.statewalker.fsm-process/src/runs.ts`:

```ts
export const runInstance = (ctx: ServerContext, run: string): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).get(run);
```

- `instancesOf<S>(ctx)` is `ctx.instances` typed by the fragment's methods: `.main`, `.get(key)`, `.keys()`, `.delete(key)`. A method whose body returns another instance's answer writes its return type out, or its type depends on itself.
- `ctx.key` is undefined in the main instance; the main instance keeps the registry of keys.
- From the runtime half, a composing adapter reaches one with `f.instance(key).server` (as the caller).
- Only the fragment reaches its instances; Workflows and jobs stay the main instance's.

Done when a test shows two keys' data apart and each surviving a sleep.

## 6. The alarm, `fetch`, `export`, `import`

`ctx.alarm.set(at)` wakes the instance at `at` (ms) and calls its method `alarm` (`ALARM`) as the runtime's own work; one alarm per instance. `fetch`, `export` and `import` are reserved names too (`docs/guide/02-server-part.md`, "Reserved methods"). Done when a test drives the alarm as `fragments/org.statewalker.fsm-process/tests/engine.test.ts` does.

Then the fragment's checks (`create-fragment`, step 8). A server part that uses something a host may lack (SQLite tables, WebAssembly) also gets host tests (`run-on-hosts`, "A fragment's own host tests").
