---
title: Runtime and server over RPC
description: "How a fragment's runtime half talks to its server part: the gateway over the server part's remote, the envelope that names the caller, acting as the runtime, cloneable values, events and changes back to the views, instances woken on their first call, keyed instances' names, moves and retries, and errors across RPC."
---

# Runtime and server over RPC

A fragment runs in two places. Its runtime half (`index.ts`) runs inside the app runtime, beside
every other fragment's: its commands, its views and its adapters. Its server part (`server.ts`)
runs in a Durable Object of its own, the fragment instance, with the fragment's storage. The two
halves never share memory: the runtime half reaches the server part only through its gateway, an
adapter whose methods are remote calls (RPC), and the server part reaches back only with events
and questions. This page follows one call across that boundary: who it acts for, what it carries,
what comes back, how an instance is woken and found after a move, and what an error looks like on
the other side. After it you can write a gateway, choose who a call acts as, send changes from the
server part to the views, and know what may cross.

![The boundary between the app runtime and the server parts zoomed: the gateway calls the server part (1), gets the answer (2), hears its events (3) and answers its questions (4); a typed change is republished to the views. Under the registry, the RPC in detail: the cloned values, the envelope, the link naming the instance, and FragmentCell.invoke building the server method's context](../diagrams/guide/07-rpc.svg)

*Level 2: zooms into the boundary between the app runtime and server parts lanes of [one fragment in the lanes](01-architecture.md) (level 1).*

The diagram keeps the lanes of the [overview](01-architecture.md) and zooms into the thin gap between the
app runtime and the server parts. Four arrows cross it: the call and its answer (orange, RPC),
an event the server part emits (violet, dashed), and a question it asks its runtime half
(orange). Under the registry band, the call itself: what the link adds, and what arrives.

## The gateway: the server part's remote, as the caller

**Status: today** for `adapter(Token, (f) => impl)`, `f.server` and `f.asRuntime()`;
**Status: prototype** for `forward(...)` and `ServerOf<Api>`.

A fragment's commands and views never call its server part. They call its gateway, an adapter
declared once in the runtime half. hello's gateway only forwards, so it is one line. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob")),

    command(Greet, async (ctx, { name }) => {
      const who = name.trim();
      const count = await ctx.get(Greeter).greet(who);
      return { message: `${await ctx.setting("greeting")}, ${who}!`, count };
    }),
```

`ctx.get(Greeter)` gives the command an adapter made for its caller, and `greet(who)` on it is an
RPC to the server part's method `greet`. The server part's methods take the context first and the
gateway's arguments after it; `satisfies ServerOf<GreeterApi, typeof state>` checks them against
the interface in `api.ts`, which imports nothing from the server part. From
`fragments/org.statewalker.hello/src/server.ts`:

```ts
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
```

What `forward` builds is a gateway over a remote. The kernel's `contribute` gives every fragment a `Proxy`
whose properties are the server part's methods: each call goes to the runtime's link with the
method's name, its arguments, the caller and the key. From
`packages/core.kernel/src/fragment.ts`:

```ts
  const remote = (caller?: string, key?: string) =>
    new Proxy({} as Remote<ServerMethods>, {
      // no `then`: an adapter that returns this remote as is may be awaited
      get: (_, method) =>
        isNoMethod(method)
          ? undefined
          : (...args: unknown[]) =>
              key === undefined
                ? link(String(method), args, caller)
                : link(String(method), args, caller, key),
    });
```

The remote has no `then`, so `await f.server` calls nothing, and every method answers a promise
(`Remote<S>`), even one the server part writes as synchronous.

A gateway that composes (it calls two methods, or adds a value only the runtime has) is written
by hand with the factory form. Its link (`AdapterLink`) holds both ways to the server part. From
`packages/core.kernel/src/fragment.ts`:

```ts
  /** The server part, as the caller (ADR point 3). */
  server: Remote<S>;
  /** The server part's instance keyed `key` (instances.ts), as the caller. */
  instance(key: string): { server: Remote<S> };
  /** The same, acting as the runtime: an explicit choice. */
  asRuntime(): { server: Remote<S>; instance(key: string): { server: Remote<S> } };
```

## Who a call acts as

**Status: today.**

![Who a call acts as: alice's page and an agent for alice reach the app runtime through the edge, which verifies their tokens; a view's action and a command act as the caller, a view's load as the runtime; the gateway's f.server acts as the caller and f.asRuntime().server as the runtime; the server part sees the envelope](../diagrams/guide/07-caller.svg)

*Level 2: zooms into the path from the clients lane to the server parts lane of the [overview](01-architecture.md) (level 0); who each call acts as.*

Every call to a server part carries an envelope that says who it is for, and the default is the
caller (ADR fragment-declaration-api, point 3). Follow the arrows from left to right:

| Where the call starts | It acts as | Why |
| --- | --- | --- |
| a command, through `ctx.get(Token)` | the command's caller (`scope.caller`) | the edge verified the caller's token; their job, their access |
| another fragment's adapter, reached from that command | the same caller | the caller crosses fragments (the ADR's amendment, finding 2) |
| a command a command runs (`ctx.runtime.run`) | the same caller | nested commands keep it |
| a view's action | the connection's caller | the member who clicked |
| a view's `load` | the runtime | one view object serves every connection |
| `f.asRuntime().server` | the runtime | an explicit choice, for the runtime's own work |
| a fragment's `start`, through `scope.get(Token)` | the runtime | the runtime half's own work |

`workspace.require(Token)` refuses a fragment's gateway (statewalker/statewalker-root#1014): code
outside a call's context names who acts, `handle.getFor(Token, caller)` or `requireFor`.

Acting as the runtime is a real difference in the server part. A job started as alice is alice's
in system.jobs, and another member may not follow it; a job started as the runtime is the
runtime's own. And the server part's access check allows everything when the envelope names no
principal, so a value computed as the runtime must not reach a member who may not see it. hello's
`tests/adapters.test.ts` checks it: another fragment's command starts a greeting as its caller,
and reaching the adapter from the workspace, the old way to act as the runtime, is refused.

## The envelope and the link

**Status: today.**

The runtime half never names an instance or builds an envelope: the app runtime's link does, for
every call. From `packages/core.app-runtime/src/runtime-cell.ts`:

```ts
      const envelope: Envelope = { appRuntime: runtimeId };
      if (caller) {
        const s = this.#callerSubject(caller);
        Object.assign(envelope, {
          principal: s.user,
          teams: s.teams,
          role: roleOf(s.level),
          ...(s.agent !== undefined ? { agent: s.agent } : {}),
        });
      }
      return this.#env.FRAGMENT.getByName(instanceName(runtimeId, fragmentId, key)).call("invoke", [
        runtimeId,
        fragmentId,
        method,
        args,
        envelope,
        ...(key !== undefined ? [key] : []),
      ] as [string, string, string, unknown[], Envelope]);
```

The envelope is `{ appRuntime, principal?, teams?, role?, agent? }` (ADR access-in-the-porcelain,
point 3, and its agents amendment). The principal comes from the token the edge verified; the
instance trusts it as given, since only the host routes to an instance: no URL reaches one from
outside. On the other side, `FragmentCell.invoke` finds the server method and builds its context
from the call: `ctx.envelope`, `ctx.appRuntime`, `ctx.key`, `ctx.access.check(uris)` (the
runtime's batched check of the principal's path rules), `ctx.state`, `ctx.storage`, and the rest
(the [server part](02-server-part.md) page lists them).

**Status: planned** for the call id: a write that may be retried after a move carries one (see
"Moves and retries" below).

## What may cross: cloneable values

**Status: today.**

Arguments and results cross by structured clone, on every host: CellB's RPC in Node, Bun and the
browser, workerd's and Cloudflare's Workers RPC. So they are plain data: objects, arrays, strings,
numbers, `null`, `Date`, `Uint8Array`, `Map`, `Set`. Never a function, a class instance (it
arrives as a plain object, its methods gone), a `Workspace` handle, a stream or a remote. The app
runtimes ADR (point 5) keeps it so on purpose: no stored stubs, `RpcTarget`s or callbacks, so an
instance can sleep, move to another node or be called from a Workflow step, and the call means
the same.

That is why an adapter is in process and its server part is not. An adapter may hand other
fragments a `FilesApi` or a callback (60 % of today's cross-fragment calls do); the gateway turns
such values into data before it calls its server part. When a server part needs the runtime's
objects, it asks (below).

## What comes back: events, changes and questions

**Status: today** for `ctx.emit`, `f.on`, `ctx.ask` and typed changes (`changed(Token, payload)`).

A server part answers its call, and it may also speak first:

- **`ctx.emit(event)`** sends a cloneable event to the app runtime that called, at most once,
  never to another runtime. The runtime half hears it with `f.on(listener)`. fsm-process's
  runtime half answers its instances' requests for an agent step this way. From
  `fragments/org.statewalker.fsm-process/src/model.ts`:

  ```ts
  export function startAgents(scope: CommandScope, f: Link): () => void {
    return f.on((event) => {
      if (!isAgentStepRequest(event)) return;
  ```

- **A typed change** is an event of one shape, `changed(Token, payload)`: hello's `greet` emits
  `changed(GreetingsChanged, { count, last: name })` (above). The server part knows no view; the
  runtime republishes the change to every open view whose type lists it in `on`, and those views
  reload. From `packages/core.kernel/src/fragment.ts`:

  ```ts
    const stop = listen((event) => {
      if (isChangeEvent(event))
        scope.workspace.publish({ kind: "change", id: event.change }, event.payload);
    });
  ```

  The events go to the app runtime as its internal method `instanceEvent`; from
  `packages/core.app-runtime/src/fragment-cell.ts`:

  ```ts
      emit: (event) => {
        void runtimes
          ?.getByName(appRuntime)
          .call("instanceEvent", [fragmentId, event])
          .catch((e) => console.error(`${fragmentId}: an event to ${appRuntime} failed:`, e));
      },
  ```

- **`ctx.ask(op, args)`** asks the runtime half and waits for its answer, which the runtime half
  declares as data, `answer: handler` in `defineFragment` (the app runtime's internal
  `objectCall`; `f.answer(handler)` in `contributes` is the older form). It is for what only
  the runtime can do: run a model, read a resource through the caller's guards. system.agents'
  Durable Object classes ask their runtime half this way.

## Instances woken on their first call

**Status: today** for waking on the first call; **Status: planned** for stand-ins built from
stored snapshots without loading the runtime half.

![Seven steps: a command gets the gateway; the first call makes the link, the host routes the name and wakes the instance, which reads its storage back and answers; later calls go direct; planned, a move sends an owner event to the runtime's link layer, which retries once if the call is safe](../diagrams/guide/07-wake.svg)

*Level 2: zooms into the server parts lane of the [overview](01-architecture.md) (level 0); an instance woken by its first call.*

The numbers in the diagram:

1. A command gets the gateway by token. It holds no link yet: a gateway is a stand-in until its
   first call.
2. The first call makes the link. The app runtime records the instance (`kv` `instances`, which
   its removal walks), names it, and the host routes the name to the instance, waking it.
3. The instance reads its storage back: it was asleep, with no memory, and its storage kept.
4. The answer returns.
5. Later calls go to the awake instance directly. When it is idle, the host evicts it; the next
   call wakes it again.

Today the app runtime runs every runtime half when it wakes (its code is bundled with the host),
but wakes no instance until a call needs it. The ADR (app-runtimes point 5) also has the runtime
register stand-ins from the contributions it stored, without running the runtime halves: that is
planned with run-time loading ([loading and catalogs](08-loading-and-catalogs.md)).

## Keyed instances' addresses

**Status: today** for `f.instance(key)` and `ctx.instances`; **Status: prototype** for
`instancesOf<S>(ctx)`.

A fragment may have more instances of itself than its main one: one per key it chooses (a run, a
document), each with its own storage and alarm (ADR keyed-fragment-instances). Their names put the
key after the fragment id with a colon. From `packages/core.kernel/src/instances.ts`:

```ts
export function instanceName(appRuntime: string, fragmentId: string, key?: string): string {
  if (key === undefined) return `${appRuntime}/${fragmentId}`;
  checkInstanceKey(key);
  return `${appRuntime}/${fragmentId}:${key}`;
}
```

So hello's main instance in alice's template runtime is `alice/template/org.statewalker.hello`,
and fsm-process's run `r42` is `alice/processes/org.statewalker.fsm-process:r42`. A key is 1 to
128 characters without `/`. Only the fragment reaches its keyed instances: its runtime half with
`f.instance(key).server` (as the caller) or `f.asRuntime().instance(key).server`, and its own
instances with `ctx.instances.get(key)`. Never the edge, never another fragment. Each call carries
the caller's envelope, as calls to the main instance do. A keyed instance registers in the main
one on its first call, so removal, export and import reach it. fsm-process reaches its runs from
its main instance, typed. From `fragments/org.statewalker.fsm-process/src/runs.ts`:

```ts
  instancesOf<RunMethods>(ctx).get(run);
```

## Moves and retries

**Status: planned** (ADR generic-fragment-do-and-run-time-loaded-code, point 10; root #988 for
the runtime's link layer, statewalker/cellb.dev#503–#507 for the hosts). The dashed parts of the
diagram above.

On a cluster of nodes, each instance's name has a target node (a weighted rendezvous pick). When
a node joins or leaves, instances move: in-flight calls finish, the instance is released, woken on
its target with its storage and alarm, and the calls that waited follow it. A fragment's code
changes nothing for this: placement is not part of the API. From the caller's side:

6. The host sends the app runtime an owner event: `moved` (an instance released, its new target)
   or `down` (a node gone). In a browser, a Web Lock per node tells the same. The runtime's link
   layer drops its link to the instance.
7. The call that failed is retried **once**, and only if it is safe: a read, or a write that
   carries a call id. The instance stores the call id in the same transaction as the write's
   effect, so a retry that reaches a node where the first attempt committed returns the stored
   result, and nothing is applied twice. Any other call fails, and the error reaches the adapter.

In the measurements of the research (cluster-rebalancing-and-failover), every instance answered
again 0.5 s after a node was killed, with no acknowledged write lost or applied twice.

## Errors across RPC

**Status: today** for errors crossing as a message; **Status: prototype** for `failed(code,
data)` and `via(...)`.

An exception thrown in a server method crosses RPC as an `Error` with its message only: its class
and its fields stay behind. So a server part does not throw a command's declared error. It
returns it as data, and the runtime half turns it into the declared error. From
`fragments/org.statewalker.hello/src/server.ts`:

```ts
    if (!instance) return failed("not-found", { job });
```

The command `GreetingJob` only forwards (`command(GreetingJob, via(Greeter, "greetingJob"), ...)`
in `index.ts`), and `via` fails it with `not-found` when the answer is `failed(...)`. The template's
scenario checks this across workerd's RPC. From `apps/template/scripts/scenario.ts`:

```ts
  // a declared error the server part answered as data (`failed`), across the host's RPC
  await assert.rejects(run(GreetingJob, { job: "nobody" }), /No greeting job "nobody"/);
```

Anything else a server method throws reaches the command as a plain error, and the command's
caller gets `internal`: a generic message, the details in the log ([commands](04-commands.md)).

## Examples

- **fsm-process** (`fragments/org.statewalker.fsm-process`): one keyed instance per run, reached
  from the main instance with `instancesOf<RunMethods>(ctx)`; its runtime half listens with `f.on`
  for the runs' requests (an agent step, a question to a person) and answers them through the
  gateway.
- **system.agents** (`fragments/system.agents/src/index.ts`): its declared `answer: answers` answers its
  Durable Object classes' `ctx.ask` with the runtime's model and tools.
- **hello's adapters test** (`fragments/org.statewalker.hello/tests/adapters.test.ts`): the same
  gateway reached as a caller and as the runtime, and what each one's job looks like to another
  member.

## The demo

The template's scenario crosses the boundary on every host: greet (a call and its answer), the
count after a sleep (an instance woken from its storage), the Hello view reloading on
`GreetingsChanged` (an event republished), a greeting later (a Workflow calling the server part
back), and a declared error answered as data. On workerd:

```sh
pnpm --filter "@statewalker/template.app^..." run build   # once: the packages the template uses
cd apps/template && node scripts/run.ts workerd
```

```text
1. An app runtime of the template; greet answers with the greeting setting and counts
   greeted Ada and Bob; a blank name refused

2. Sleep: the count is kept in the fragment's instance
   2 greetings, the last Bob

3. The Hello view, on a subscriber connection
   typed Grace in the view: Hi, Grace! (3 greetings)

4. A greeting later is a job (a Workflow); a restart while it waits does not stop it
   the job greeted Lin once after the restart (4 greetings)
…
OK: every step passed
```

The same runs with `node`, `cellb`, `bun` and `browser` in place of `workerd`; `cloudflare` needs
a Cloudflare account and `wrangler`.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `adapter(Token, factory)` | `(f: AdapterLink) => T` | `packages/core.kernel/src/fragment.ts` | today |
| `forward(...names)` | a gateway forwarding each name, as the caller | `packages/core.kernel/src/fragment.ts` | prototype |
| `ServerOf<Api>` | the server methods that give `Api` | `packages/core.kernel/src/fragment.ts` | prototype |
| `Remote<S>` | the server methods without context, async | `packages/core.kernel/src/fragment.ts` | today |
| `f.server`, `f.instance(key).server` | the server part, as the caller | `AdapterLink` | today |
| `f.asRuntime()` | the same, as the runtime | `AdapterLink` | today |
| `f.on(listener)` | the runtime half hears events | `FragmentLink` | today |
| `answer: handler` in `defineFragment` (`f.answer(handler)`, older) | the runtime half answers asks | `Fragment` | prototype |
| `Envelope` | `{ appRuntime, principal?, teams?, role?, agent? }` | `packages/core.kernel/src/fragment.ts` | today |
| `ctx.emit(event)`, `ctx.ask(op, args)` | to the app runtime that called | `ServerContext` | today |
| `changed(Token, payload)`, `isChangeEvent` | a typed change as an event | `packages/core.kernel/src/errors.ts` | today |
| `failed(code, data)`, `isFailed` | a declared error answered as data | `packages/core.kernel/src/errors.ts` | prototype |
| `instanceName`, `instanceOf` | `<app runtime>/<fragment id>[:<key>]` | `packages/core.kernel/src/instances.ts` | today |
| `instancesOf<S>(ctx)` | `ctx.instances`, typed | `packages/core.kernel/src/fragment.ts` | prototype |
| `FragmentCell.invoke` | the instance's side of every call | `packages/core.app-runtime/src/fragment-cell.ts` | today |
| owner events, call ids, one retry | `moved`, `down`; a write's call id | ADR generic-fragment-do, point 10 | planned |
