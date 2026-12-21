---
title: Architecture overview
description: "The whole picture of a StateWalker application in five lanes, one fragment's parts in the same lanes, who may call whom, and one request followed end to end: a person clicks Greet, an agent calls greet over MCP."
---

# Architecture overview

A StateWalker application is a list of fragments running in one **app runtime** per user and
application. This page shows the whole picture first (level 0), then one fragment's parts in the
same picture (level 1), the rules for who may call whom, and one request followed through every
part: a person clicks Greet on the Hello view, and an AI agent calls the same command over MCP.
After it you know where each file of a fragment runs and which path a call takes, and the other
pages of the [fragment guide](README.md) zoom into one lane each.

![Level 0: clients reach the edge, then the app runtime, whose view hub, commands and adapters sit over its registry; adapters call their fragment's server part over RPC as the caller; the server part keeps its storage, reaches its keyed instances and starts Workflows; code loads from the archive store](../diagrams/guide/l0-overview.svg)

## The five lanes

**Status: today.** Every diagram of this guide draws the same five lanes, left to right
([legend](legend.md)):

| Lane | What runs there | One per |
| --- | --- | --- |
| **Clients** | a page (it draws A2UI surfaces), an AI agent or MCP client, a program calling the JSON API | connection |
| **Edge** | the one HTTP entry: it checks the caller's Biscuit token and routes to the app runtime | host |
| **App runtime** | a Durable Object holding the workspace, the registry, the view hub, the commands and the adapters | user and application |
| **Server parts** | each fragment's server part, a Durable Object (its *fragment instance*) with its own storage; its keyed instances | app runtime and fragment (and key) |
| **Host services** | the Workflow engine, the catalog of fragments on offer, the archive store of their code | host |

Read a diagram from the left: a request comes from a client, passes the edge, runs in the app
runtime, and reaches data in a server part. Nothing in the app runtime survives a sleep unless a
server part keeps it.

## One fragment in the lanes

**Status: prototype** (the declaration API of the ADR *fragment-declaration-api*, statewalker-root).
A fragment is one package. Its files land in different lanes:

![Level 1: the hello fragment part by part in the same lanes: client.ts in the clients lane, optional; its view type, commands and the Greeter adapter in the app runtime with its contributions in the registry; its server part with defineServer methods, storage and keyed instances; its Workflow and its archive in the host lane; api.ts under all of them](../diagrams/guide/l1-fragment.svg)

| File | Part | Lane |
| --- | --- | --- |
| `api.ts` | the contract: `ID`, tokens of commands, adapters, changes and views, with their schemas and types | imported by every part and every other fragment |
| `index.ts` | the runtime half: `defineFragment({ id, requires, settings, contributes: [...] })` | App runtime |
| `server.ts` | the server part: `defineServer(methods, { state, workflows })`, the package's `./server` entry | Server parts |
| `client.ts` | the client half: React components for custom view parts; optional | Clients |

The hello fragment, `fragments/org.statewalker.hello`, is the template. Its contract declares the
command `greet`, the adapter `Greeter`, the change `GreetingsChanged` and the view `Hello`. From
`fragments/org.statewalker.hello/src/api.ts`:

```ts
export const ID = "org.statewalker.hello";
const { command, adapter, change, viewObject } = declare(ID);
// …
export const Greet = command("greet", {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});
// …
export const Greeter = adapter<GreeterApi>("greeter");

/** The greetings changed: a greeting counted, by a command or by a greeting later's Workflow. */
export const GreetingsChanged = change<Greetings>("greetings-changed");
```

Its runtime half contributes the gateway, the command and the view. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
  contributes: [
    // the greetings, as the caller: a greeting later is the caller's job
    adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob")),

    command(Greet, async (ctx, { name }) => {
      const who = name.trim();
      const count = await ctx.get(Greeter).greet(who);
      return { message: `${await ctx.setting("greeting")}, ${who}!`, count };
    }),
    // …
```

Its server part keeps the count. From `fragments/org.statewalker.hello/src/server.ts`:

```ts
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
```

The runtime half never imports `server.ts` as a value: the host pairs the two halves. In a test
or a catalog built today, `withServer` does it. From `apps/template/catalog.ts`:

```ts
// hello's halves are built apart (prototype P1): its runtime half, its server part, its version
const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
```

hello has no `client.ts`: its `viewType` carries `title` and `icon`, which the hub sends with the
surface (statewalker/statewalker-root#1007), so a fragment whose views are all A2UI needs no
client half.

## Who may call whom

**Status: today** for the rules; several fragments not yet migrated still break the first one
([the parts and how they talk](../architecture.md), "Where the code stands today").

| Part | Lives in | May call | Is called by |
| --- | --- | --- | --- |
| **Server part** | its own Durable Object (or a facet) | its keyed instances, its Workflows, the runtime that called it (`ctx.access`, `ctx.emit`, `ctx.ask`) | its own fragment's adapters, its Workflows |
| **Adapter** | the app runtime | its fragment's server part, other adapters | views, commands, other fragments' adapters |
| **Command** | the app runtime | adapters, other commands (`ctx.runtime.run`) | pages, agents, MCP, the JSON API, HTTP routes, menus, view actions |
| **View object** | the app runtime's view hub | adapters, commands | the view hub, for its subscribed clients |
| **Workflow** | the host's engine | its fragment's server part (`server.<method>`), its runtime half | its fragment's server part (`ctx.jobs`, `workflowOf(ctx, Flow)`) |
| **Client** | a page, an agent, an MCP client, a program | the edge | nothing |

Three rules follow:

- **A server part is reached only through its own fragment's adapters.** No view, no command and
  no other fragment calls it, and one server part never calls another fragment's.
- **Fragments meet only through adapters and commands**, found in the registry by typed token
  (`ctx.get(Token)`), never by importing each other's code. They import each other's `api.ts`
  only.
- **A call carries its caller.** A gateway (`adapter(Token, forward(...))`) acts as the call's
  caller, so the server part sees who asks (`ctx.envelope`) and checks what it answers. Acting as
  the runtime is explicit: `f.asRuntime().server`.

## One request, end to end

**Status: today**, with the gateway (`forward`) and the schemas (`s.*`) as prototypes. The diagram
follows two requests through the lanes: a person clicks Greet on the Hello view (steps 1 to 9),
and an AI agent calls the same command as an MCP tool (steps a to c), which joins the first at
step 3.

![One request end to end, with numbered steps: the page's action passes the edge to the Hello view, which runs the command Greet; the command gets the Greeter adapter by token; the gateway calls hello's server part over RPC as the caller; the server part counts in its storage and announces GreetingsChanged; the runtime half republishes it; the Hello view reloads through the adapter; the hub sends the difference as A2UI. An agent's MCP call passes the edge and runs the same command](../diagrams/guide/01-request-walkthrough.svg)

*Level 2: zooms into every lane of the level 1 diagram above (one fragment in the lanes); hello's parts, as numbered steps.*

**A person clicks Greet.**

1. The page sends the Hello view's action `greet` as A2UI over its WebSocket. The edge checked
   the member's token when the socket opened; the view hub runs the action for the connection's
   caller.
2. The view's action runs the command, as any client would. From
   `fragments/org.statewalker.hello/src/index.ts`, in the view type's `actions`:

   ```ts
   async greet({ object, ctx }) {
     const r = await ctx.command(Greet).settle({ name: String(object.fields.name) });
     object.data.message = "value" in r ? r.value.message : r.error.message;
   },
   ```

   `ctx.command(Token)` (a prototype of transparent command calls, page 04) runs the command
   through the runtime with its checks; `settle` answers the value or the declared error as data.
   Today's form is `ctx.runtime.run(Greet, { name })`.
3. The runtime checks the input against the token's schema (`{ name }`: 1 to 100 characters, not
   blank; a refused name is the declared error `invalid-input`), then runs the handler, which
   asks the registry for the adapter: `ctx.get(Greeter)`. The registry creates it for this call's
   caller.
4. The gateway forwards `greet(who)` to hello's server part over RPC. The envelope names the
   caller; arguments and result are cloned.
5. The server method counts in the instance's own stored state (`state.put("count", count)`). The count
   survives the instance's sleep.
6. It announces `changed(GreetingsChanged, { count, last })` with `emit` and answers the new
   count, which goes back through the gateway to the handler; the runtime checks the handler's
   result against the token's `output` and answers `{ message, count }`.
7. The runtime half hears the change and republishes it to every open view whose type lists it
   in `on`.
8. The Hello view reloads: its `load` reads `ctx.get(Greeter).greetings()`. A view's `load` acts
   as the runtime, since one view object serves every connection.
9. The view hub sends every subscribed client the difference, as A2UI. A second tab on the same
   view sees the new count without asking.

**An agent calls greet.** `Greet` is exposed to `agent` and `mcp`, so the runtime lists it as an
MCP tool named `org_statewalker_hello__greet` (`.` becomes `_`, `/` becomes `__`).

- **a.** The agent sends `tools/call` to `POST /mcp/<user>/<name>` with its Biscuit token.
- **b.** The edge checks the token and hands the call to the app runtime, which checks the
  arguments and runs the same command Greet, under the agent's access (never more than the
  member it acts for): steps 3 to 9 above. A page showing the Hello view updates too.
- **c.** The agent gets the tool result, `{ message, count }` as structured content, or a result
  with `isError` and the declared error's `code` and `data`.

A program reaches the same command through the JSON API, and the result is the same. One
declaration in `api.ts` serves the menu, the view, the agent, MCP and HTTP.

## Examples

- **The same split with a list**: `fragments/org.statewalker.notes` keeps its notes
  in its server part and its commands, views and menus in the runtime half, the same split as
  hello with a list instead of a counter.
- **A request that never reaches a server part**: the markdown fragment's `Outline` adapter
  (`fragments/org.statewalker.markdown`) reads a note through another fragment's `FileContent`
  adapter and computes in the runtime: an adapter need not be a gateway.
- **Long work**: hello's Greet later starts a Workflow from its server part; the
  [server part page](02-server-part.md) follows it.

## The demo

The template application runs hello on the in-process host:

```sh
pnpm --filter "@statewalker/template.app^..." run build   # once, from the repository root
cd apps/template && node scripts/run.ts serve              # then open http://127.0.0.1:8080/
```

Type a name and click Greet: the message and the count change. Open the page in a second tab:
both show the same count, since the view object lives in the app runtime. Restart the command:
the count is kept (`data/serve-node`). The same steps run as a test,
`apps/template/tests/hello.test.ts`, which also checks that agents see
`org_statewalker_hello__greet` and `org_statewalker_hello__greetings` as MCP tools
(`cd apps/template && pnpm exec vitest run tests/hello.test.ts`). The site's *Elements* page shows
two views of one object live.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `declare(ID)` | `{ command, adapter, change, viewObject }`, every key `<ID>/<local>` | `packages/core.kernel/src/schema.ts` (`@statewalker/core.kernel/schema`) | prototype |
| `s.*` | plain JSON Schema builders: `s.string`, `s.integer`, `s.object`, … | `packages/core.kernel/src/schema.ts` | prototype |
| `defineFragment` | `({ id, title, settings, requires, contributes: [...] })` | `packages/core.kernel/src/fragment.ts` | today (array `contributes`: prototype) |
| `adapter(Token, forward(...names))` | the gateway: forwards named methods to the server part as the caller | `packages/core.kernel/src/fragment.ts` | prototype |
| `command(Token, run, { menu })` | one declaration per command: handler, title, menu item | `packages/core.kernel/src/fragment.ts` | today |
| `ctx.command(Token).settle(args)` | runs a command from a view or a handler; the value or the error as data | `packages/core.kernel/src/calls.ts` | prototype |
| `ctx.get(Token)` | an adapter for the call's caller, found by token | `packages/core.kernel/src/fragment.ts` | today |
| `changed(Token, payload)` | a typed change; `on: [Token]` reloads the views that list it | `packages/core.kernel/src/errors.ts` | today |
| `defineServer(methods, { state, workflows })` | the server part: methods `(ctx, ...args)`, its stored state, its Workflows | `packages/core.kernel/src/fragment.ts` | today |
| `ServerOf<Api>` | checks the server methods against the gateway's interface | `packages/core.kernel/src/fragment.ts` | prototype |
| `withServer(runtime, server, { version })` | pairs the halves in a catalog or a test | `packages/core.kernel/src/fragment.ts` | prototype |
| `toolName(command)` | `org.statewalker.hello/greet` → `org_statewalker_hello__greet` | `packages/core.kernel/src/keys.ts` | today |
| `POST /mcp/<user>/<name>` | a runtime's `mcp`-exposed commands as an MCP server | `packages/core.app-runtime/src/edge/mcp.ts` | today |
