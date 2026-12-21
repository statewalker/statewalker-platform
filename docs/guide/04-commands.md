---
title: Commands
description: "One declaration per command and one API for every caller: the token in api.ts with its schemas, title, access and exposures; the handler with its menu; declared errors; nested calls and the caller; and how people, agents, MCP clients and programs reach the same command."
---

# Commands

A command is a typed operation with an input, an output and declared errors. It is the one thing a
fragment offers to every caller: a person's menu item or view action, an AI agent's tool, an MCP
client's tool, a program's JSON API call or HTTP request. Its contract (a token) lives in the
fragment's `api.ts`; its handler runs in the runtime half, inside the app runtime, and reaches
state only through adapters, as its caller. The app runtime checks the input before the handler
runs and the result and failures after it, so every caller gets the same answers. After this page
you can declare a command, write its handler and menu item, fail with a declared error, call
another command, choose who may run it, and call it yourself from the page, an MCP client or
`curl`.

![The commands column of the app runtime zoomed into the token, the runtime's checks and the handler; a page reaches it through a view's action, an agent, an MCP client and a program through the edge's JSON API, MCP and commands routes; the handler gets its gateway and other fragments' adapters by token, as the caller; the registry holds the checked command by id](../diagrams/guide/04-command.svg)

*Level 2: zooms into the commands column of the app runtime lane of [one fragment in the lanes](01-architecture.md) (level 1).*

The diagram keeps the lanes of the [overview](01-architecture.md). Every way in arrives at the same
command in the registry: a page over A2UI through a view's action (cyan, then the gray in-process
call), everyone else through the edge (blue). The runtime checks the call, the handler runs, and
the handler gets adapters by token (olive): its own gateway, which calls the server part over RPC
as the caller, and other fragments' adapters, which act as the same caller.

## The token: the command's contract

**Status: today** for the token's fields (`title`, `access`, `expose`, `input`, `output`,
`errors`, `http`); **Status: prototype** for `declare(ID)` and the kernel's schema API `s.*`.

A command starts as a token in `api.ts`. From `fragments/org.statewalker.hello/src/api.ts`:

```ts
import { declare, type Infer, s } from "@statewalker/core.kernel/schema";

export const ID = "org.statewalker.hello";
const { command, adapter, change, viewObject } = declare(ID);
// …
const Name = s.string({
  pattern: /\S/,
  maxLength: MAX_NAME,
  description: `Who to greet (1 to ${MAX_NAME} characters)`,
});
const Count = s.integer({ minimum: 0 });
const Greeting = s.object({ message: s.string(), count: Count });
// …
/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
export const Greet = command("greet", {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});
```

`declare(ID)` builds every key from a local key: this token's id is `org.statewalker.hello/greet`.
The token is plain data. What each field does:

- **`title`** is what the page shows by default, what agents see as the tool's title and what the
  fragment's `api.json` carries. It is part of the contract.
- **`input`** is the arguments' schema. A record of schemas (`{ name: Name }`) is a strict object:
  `greet` takes `name` and nothing else. Its type is inferred: the handler's `args` is
  `{ name: string }`, with no generic parameter to keep in step.
- **`output`** is the result's schema, checked after the handler. Its type is the handler's return
  type.
- **`errors`** declares the failures a caller may handle, by code (below).
- **`access`** is what running it needs: `"read"`, `"write"` (the default) or `"admin"`. A
  viewer may run only read commands; an owner runs admin ones.
- **`expose`** lists who besides a person's page may run it: `"agent"`, `"mcp"`, `"http"`
  (below). With none, the command is internal: the page, and other commands, run it.
- **`http`** gives it a route of its own, `{ method, path }`, under `<prefix>/http/<fragment
  id>/<path>`; declaring one exposes it to `"http"`.

A second token of hello's declares an error and a read level. From
`fragments/org.statewalker.hello/src/api.ts`:

```ts
/** A greeting job's status: its Workflow instance's, and its greeting once complete. */
export const GreetingJob = command("greeting-job", {
  title: "Greeting job",
  access: "read",
  expose: ["agent", "mcp"],
  input: { job: s.string({ description: "The job's id, as greet-later gave it" }) },
  output: Status,
  errors: {
    "not-found": s.object({ job: s.string() }, { description: 'No greeting job "{job}"' }),
  },
});
```

### Schemas

**Status: prototype.** The builders of `@statewalker/core.kernel/schema` (`s.string`,
`s.integer`, `s.object`, `s.array`, `s.enum`, `s.union`, `s.nullable`, `s.optional`, `s.record`,
`s.json<T>` for anything else) return objects that *are* plain JSON Schema 2020-12, typed through
`Infer<typeof X>`. So the JSON an agent reads is exactly the JSON the runtime checks: a
refinement JSON Schema cannot say cannot be written. Each one is also a Standard Schema, and its
own `~standard.validate` checks values with `@cfworker/json-schema`. hello's `api.ts` imports no
schema library. Research 08 (statewalker-root,
`subjects/platform/research/fragment-declaration-alternatives/08-kernel-validation-api.md`)
measured the choice.

**Status: today** (the ADR's amendment of 2026-12-21, "Standard Schema is the validation API").
Every check is the schema's own `~standard.validate`: a command's input, output and declared
errors' data, and each `state.put`. The token keeps the schema object beside its JSON, and the
runtime asks that object: a kernel schema checks with `@cfworker/json-schema`, a Valibot schema
with Valibot (in its own words), a zod schema with zod. Plain JSON Schema with no `~standard` is
checked as `s.json(schema)`. No host and no cell installs a validator, so a fragment's Worker
carries the checkers its own schemas need and no other (`apps/template/tests/build.test.ts`). A
command's checks may await an async schema; stored state can't (below, and page 02).

Plain JSON Schema stays accepted, typed by its author with `s.json<T>(...)`. The old
`commandToken<A, R>(id, { input })` form, its types written apart from its schemas, is removed
(statewalker/statewalker-root#1014); every token has a title. From
`fragments/org.statewalker.notes/src/api.ts`:

```ts
export const AddNote = command("add", {
  title: "Add Note",
  expose: ["agent", "mcp"],
  input: { text: Text },
  output: NoteSchema,
});
```

**Status: prototype** (decided in the ADR's amendment of 2026-12-21, points 7 and 8). A fragment
that wants a validation library's strict types and completion uses it through the same `./schema`
entry: wherever `declare(ID)` takes a kernel schema it also takes any library's Standard Schema
object (Valibot, zod 4, ArkType). Its JSON comes from the schema's `~standard.jsonSchema`, or from
a converter given once to `declare`; its types come from the library. The kernel depends on no
library, and there is no `./valibot` entry any more. From
`packages/core.kernel/tests/fixtures/libraries/api-valibot.ts`, hello's contract in Valibot:

```ts
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { declare, type Infer, s } from "../../../src/schema.js";
// …
const { command } = declare(ID, { toJsonSchema: toStandardJsonSchema });

const Name = v.pipe(v.string(), v.regex(/\S/), v.maxLength(100), v.description("Who to greet"));
```

The JSON is taken once and published (`api.json`, MCP, OpenAPI), and the library's own
`validate` checks values: the library is a dependency of the fragment that uses it. A schema given
alone (`input: v.object(…)`) keeps its library's check; a record of schemas
(`input: { name: Name }`) is the kernel's strict object, checked as its JSON. A refinement or a
transform JSON Schema cannot say is refused when the token is made, so what agents see is what is
checked. An exported type is written over a kernel schema or a token
(`s.from(schema, toStandardJsonSchema)`), never over the library's type. The guide, the skills and
the examples write `s.*`; `apps/template/tests/standard-schema/` runs a fragment in Valibot on
each host.

## The handler: `command(Token, run, { menu })`

**Status: today** for `command(Token, run, { title, menu })`, `ctx.get` and `ctx.t`;
**Status: prototype** for `ctx.setting(key)`.

The runtime half contributes one `command(...)` per token: the handler, the page's title when it
differs from the token's, and its menu items, in one declaration. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    command(Greet, async (ctx, { name }) => {
      const who = name.trim();
      const count = await ctx.get(Greeter).greet(who);
      return { message: `${await ctx.setting("greeting")}, ${who}!`, count };
    }),
    // …
    command(ShowHello, async (ctx) => ({ surfaceId: await ctx.get(Views).open(Hello) }), {
      menu: { menu: "view", group: "5", icon: "info" },
    }),
```

`run` gets a context and the token's arguments, already checked, and answers the token's output.
The context (`Ctx`, `packages/core.kernel/src/fragment.ts`):

| Member | What it gives | Status |
| --- | --- | --- |
| `ctx.get(Token)` | an adapter acting as this call's caller: the fragment's own gateway or another fragment's adapter | today |
| `ctx.t(key, english, params)` | the fragment's text in the interface language, `{name}` filled from `params` | today |
| `ctx.setting(key)` | a setting of this fragment (`<id>/<key>`), through the workspace's scope chain | prototype |
| `ctx.runtime.run(Token, args)` | runs another command, as the same caller | today |
| `ctx.command(Token)`, `ctx.commands(api)` | the same, as typed functions (below) | prototype |
| `ctx.workspace`, `ctx.caller`, `ctx.ask` | the workspace; the caller's token (never put it in a reply or a log); asking the caller's person | today |

A handler never calls the server part: it reaches state through an adapter, here the gateway
`Greeter` (the adapters page of this guide explains gateways).

### Menus, keys and icons

**Status: today.** `menu` takes one item or a list. An item names its menu (`file`, `edit`,
`view`, `help` in the menu bar; `system.explorer/context` and other menus views define), a
`group`, an `icon` (a name the page draws, or `asset:<file>`), a `key` the page binds, fixed
`args`, `when` for a context menu, `page` for what only a page can do (`"upload"`,
`"download"`, `"copy"`) and `destructive`. Its title is the command's unless the item gives its
own. Fragments not yet migrated declare menu items apart, as
`fragments/system.explorer/src/menus.ts` still does:

```ts
  menu(Rename, { menu: "edit", title: "Rename…", group: "2", key: "F2", icon: "pencil" }),
  menu(Delete, {
    menu: "edit",
    title: "Delete",
    group: "2",
    key: "Delete",
    icon: "trash-2",
    destructive: true,
  }),
```

A menu item is a way in for people only: clicking it runs the command as the person, with the
same checks as every other caller.

## Declared errors: `fail`, `invalid-input`, `internal`

**Status: today.** A handler ends with a declared error by throwing `fail(Token, code, data)`;
`code` must be one the token declares and `data` must fit its schema (the compiler checks both).
The error schema's `description` is the English message, its `{field}`s filled from `data`, and
the runtime translates it from the fragment's text `error.<code>`. hello's French test
(`fragments/org.statewalker.hello/tests/app.test.ts`) adds the text and gets the error in French:

```ts
      messages("fr", { "error.not-found": "Aucune salutation « {job} »" }, "org.statewalker.hello"),
```

The runtime adds two codes of its own:

- **`invalid-input`**: the arguments do not fit `input`. Its `data.problems` lists
  `[{ at, message }]`, and its message names each property by its `description`, under the
  runtime's text `error.invalid-input` ("Invalid arguments: {problems}").
- **`internal`**: anything else the handler throws, a declared code whose data does not fit, or a
  result that does not fit `output`. The caller gets "Something went wrong" (the runtime's
  `error.internal`); the details go to the log only.

Refusals are not failures: a caller who may not run the command gets `401` or `403`, not a code.

### A declared error from the server part: `failed(code, data)`

**Status: prototype.** An error thrown in the server part crosses RPC without its fields, so it
cannot carry a code. A server method answers the declared error as data instead. From
`fragments/org.statewalker.hello/src/server.ts`:

```ts
  /** A greeting job's status; the declared error "not-found", as data, for no such job. */
  greetingJob: async (ctx, job: string) => {
    const instance = await workflowOf(ctx, greetLater)
      .get(job)
      .catch(() => undefined);
    if (!instance) return failed("not-found", { job });
```

The gateway's interface says so (`fragments/org.statewalker.hello/src/api.ts`):

```ts
  greetingJob(job: string): Promise<GreetingJobStatus | Failed<"not-found", { job: string }>>;
```

A handler turns it into `fail(Token, code, data)` (`isFailed(value)` tells it apart), or `via`
does it for a pure forward (below). Fragments not yet migrated throw a plain error, as
`fragments/org.statewalker.notes/src/commands.ts` does, and their callers see only a message:

```ts
  throw new Error(t("error.noNote", 'No note "{id}"', { id }));
```

## Where the checks run

**Status: today** for the checks and the HTTP statuses; **Status: prototype** for `failed` (step
7); **Status: planned** where the table says so.

![One call as nine numbered steps: an MCP client calls greet, the edge checks the token, the runtime's entry checks access and exposure, the input is checked, the handler runs, gets the gateway, which calls the server part over RPC as the caller; the server part answers a value or failed; the runtime checks output and maps errors; the answer goes back; below, what a value, invalid-input, a declared code and internal give each caller](../diagrams/guide/04-validation.svg)

*Level 2: zooms into the commands column of [one fragment in the lanes](01-architecture.md) (level 1); one call as numbered steps.*

1. A client calls: here an MCP client calls the tool `org_statewalker_hello__greet`.
2. The edge checks the caller's Biscuit token; the runtime's entry checks that this caller may
   run the command (its `access` against their role) and that it is exposed to this way in (an
   agent's token runs only `agent`-exposed commands).
3. The runtime checks the arguments against `input`: a mismatch is `invalid-input`, and the
   handler never runs.
4. The handler runs.
5. It gets the gateway by token (`ctx.get(Greeter)`), created for this caller.
6. The gateway calls the server part over RPC, with an envelope naming the caller.
7. The server part answers a value, or a declared error as data (`failed`). It checks only what it
   stores (`state.put`), with each key's own schema.
8. The runtime checks the result against `output`, and maps failures: a declared code with data
   that fits keeps its code and translated message; anything else is `internal`.
9. The answer goes back to the client.

All of it is `checked()` in `packages/core.app-runtime/src/command-checks.ts`, which wraps every
command the registry holds. Every way in (the JSON API, MCP, an HTTP route, a view's action, a
command run by another) reaches the command through the registry, so every caller is answered
alike:

| Outcome | JSON API, HTTP | MCP `tools/call` | Status |
| --- | --- | --- | --- |
| a value | `200 { "value": … }` | `content` (the JSON as text) and `structuredContent` | today |
| `invalid-input` | `400 { "error": "<message>" }` | `isError: true`, the message as text | today |
| a declared code | `422 { "error": "<message>" }` | `isError: true`, the message as text | today |
| `internal` | `500 { "error": "Something went wrong" }` | `isError: true`, the message as text | today |
| the failure's code and data | `{ "error": { code, message, data } }` | `structuredContent: { code, data }` | planned |
| typed responses | OpenAPI `200` from `output`, `400`, `422` `oneOf` the declared errors, `500` | `outputSchema` from `output` | planned |

The runtime already keeps each failure whole (`{ code, message, data }`, `EntryReply.failure` in
`packages/core.app-runtime/src/runtime-cell.ts`); the edge answers only its message so far. The
planned rows are ADR point 10's (statewalker-root,
`subjects/platform/adr/2026-12-20-fragment-declaration-api.md`).

## Calling another command, and who it acts as

**Status: today** for `ctx.runtime.run`, the caller crossing fragments and the nested-failure
rule.

A command may run another, its own fragment's or another fragment's. It runs as the same caller:
`ctx.runtime` is bound to the call's caller, and an adapter that another fragment's command
reaches through `ctx.get` acts for that caller too. So a read command cannot do write work by
calling a write command for a viewer: the inner call is checked as the viewer's and refused.

When command A runs command B and B fails with a declared code, A's caller gets that code only if
A declares it too, with a schema B's data fits; otherwise A's caller gets `internal` and the log
has B's error. A command never leaks another's errors it did not promise.

The caller of each kind of call:

| Call | Acts as |
| --- | --- |
| a command run from the page, an agent, MCP or a program | the request's caller (their token) |
| a command run by another command | the outer command's caller |
| a view's action | the connection's caller |
| a view's `load` | the runtime (one view object serves every connection) |
| an adapter in any of these | the same caller; the runtime only through `f.asRuntime()` |

## Transparent command calls

**Status: prototype.** Two additions make commands simpler to declare and to call, with the
runtime half and the server part kept apart: a command still runs in the runtime and reaches the
server part only through an adapter. They come from research 09 (statewalker-root,
`subjects/platform/research/fragment-declaration-alternatives/09-transparent-commands.md`), are
decided by the ADR's amendment of 2026-12-21 (points 1 and 10), and are built on this branch as
prototype P5.

### Declaring a forward without a handler: `via`

A command that only forwards to an adapter method needs no handler. From
`fragments/org.statewalker.hello/src/index.ts`:

```ts
    // pure forwards: no handler; still run here, through the adapter, as the caller
    command(CountGreetings, via(Greeter, "greetings")),
    // …
    command(GreetingJob, via(Greeter, "greetingJob"), { args: ({ job }) => [job] }),
```

`via(Adapter, "method")` gets the adapter as the call's caller, calls the method (with the input
as its one argument, none when the input has no property, or what `args` maps it to), turns a
`failed(code, data)` answer into `fail(Token, code, data)`, and answers the rest. The runtime
checks it like any handler, and `menu` works as before. The compiler checks the forward against
the token: the arguments, the result against `output`, each `Failed` code and its data against
`errors`; a mismatch is a type error on the `contributes` element. The contribution records
`via: { adapter, method }` as data.

### Calling a command as a typed function

`ctx.command(Token)` gives a typed function over `ctx.runtime.run`; `ctx.commands(api)` gives one
per command token of a fragment's `api.ts`, named after the export with a lower-case first
letter. Outside a command, `callOf(runner, Token)` and `commandsOf(runner, api)` do the same over
anything that can run commands (a test application, a runtime). A call takes the path every
caller takes, so the checks, the access check and the nested-failure rule hold. From
`fragments/org.statewalker.hello/tests/calls.test.ts`, another fragment that knows only hello's
`api.ts`:

```ts
    command(Ask, async (ctx, { job }) => {
      const { status } = await ctx.commands(HelloApi).greetingJob({ job });
      return { status, known: true };
    }),
    // …
    command(Peek, async (ctx, { job }) => {
      try {
        return await ctx.command(HelloApi.GreetingJob)({ job });
      } catch (e) {
        if (isFail(e, HelloApi.GreetingJob, "not-found")) return { status: `none: ${e.data.job}` };
        throw e;
      }
    }),
```

`isFail(e, Token, code)` narrows the failure, so `e.data.job` is typed. `.settle(input)` answers
the failure as data instead of throwing, `{ value } | { error: { code, message, data } }`; hello's
view action uses it (`fragments/org.statewalker.hello/src/index.ts`):

```ts
        async greet({ object, ctx }) {
          const r = await ctx.command(Greet).settle({ name: String(object.fields.name) });
          object.data.message = "value" in r ? r.value.message : r.error.message;
        },
```

A test drives a fragment the same way, without casts (`fragments/org.statewalker.hello/tests/calls.test.ts`):

```ts
  const h = commandsOf(app, HelloApi);
  expect(await h.greet({ name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
```

What is not transparent: a call is a full command run (checks, access, failure mapping at each
level), more than calling an adapter, so inside one fragment adapters stay the way to state; a
call can be refused (`AuthError`), and `settle` turns only command failures into data, never
refusals. Research 09 lists the open points (the test helper over the edge loses the code; the
names `fail`/`failed` and `isFail`/`isFailed` may change before 0.1.0).

## One command, every caller

**Status: today** for `agent`, `mcp` and `http`; **Status: planned** for tags.

![Hello's Greet declared once and reached four ways: the page's menu item and the Hello view's action, the assistant's agent tools, an MCP client's tool, a program's JSON API or commands route; the registry holds it once by id, and a strip under them says what each value of expose opens](../diagrams/guide/04-exposures.svg)

*Level 2: zooms into the clients and edge lanes and the commands column of [one fragment in the lanes](01-architecture.md) (level 1).*

- **People.** The page shows the command's menu items, binds their keys and runs them; a view's
  action runs a command as the connection's caller (the views page of this guide). Every command
  is open to a person's page whatever `expose` says, under the person's access.
- **Agents in the runtime** (`expose: ["agent"]`). A fragment that runs agents, such as
  `org.statewalker.assistant`, offers them the agent-exposed commands as tools
  (`fragments/org.statewalker.assistant/src/session.ts`). A token narrowed for an agent
  (`asAgent`) runs only those, wherever it calls from; an agent never gets more than its user.
- **MCP** (`expose: ["mcp"]`). The app runtime is one MCP server at `<prefix>/mcp`
  (`/runtimes/<user>/<name>/mcp`, `packages/core.app-runtime/src/edge/mcp.ts`). Each mcp-exposed
  command is a tool named from its id (`org_statewalker_hello__greet`), its `title` the token's,
  its `inputSchema` the token's `input`; a result is `structuredContent` when it is an object; a
  failure is a result with `isError`. A command that asks its person (`ctx.ask`) asks an MCP
  client that takes elicitations in band.
- **Programs.** The JSON API runs any command the caller may run: `POST <prefix>/api/run` with
  `{ "args": ["<command id>", { …arguments } ] }`. A command exposed to `"http"` also answers at
  `POST <prefix>/commands/<command id>` (the body is its arguments), and at its own route when it
  declares `http`. `GET <prefix>/.well-known/openapi.json` lists what the caller may call.
- **Tags** (statewalker-root ADR `2026-12-19-tokens-for-external-agents.md`). A token will declare
  `tags` beside `access` and `expose`, and an external agent's OAuth scopes will select commands by
  id, tag or tag prefix; admin commands only by exact id.

The routes are ADR *runtime-urls-discovery-and-peers*'s; the exposures ADR
*commands-exposures-and-agents*'s, whose fourth exposure, `task`, was superseded by
*jobs-as-workflows*: a long command starts a job of the caller's instead, as hello's `GreetLater`
does.

## Examples

- **notes** (`fragments/org.statewalker.notes/src/commands.ts`): titles on the tokens, the server
  part reached through its `Notes` adapter, menu items in each command's declaration, and a
  missing note as a declared error (`fail`), so its callers get a code. The old forms (a title as
  the third argument, `f.server` in a handler, an undeclared `throw`) are removed: an undeclared
  throw of any command is `internal` (statewalker/statewalker-root#1014).
- **system.explorer** (`fragments/system.explorer/src/menus.ts`): many menu items with keys
  (`F2`, `Delete`, `Ctrl+X`), `page: "upload"` and `"download"`, and `destructive`.
- **fsm-process and file-sync** (`fragments/org.statewalker.fsm-process/src/api.ts`,
  `fragments/org.statewalker.file-sync/src/api.ts`): commands with `access: "admin"`, which only
  an owner runs.

## Demo: greet over the JSON API and MCP

Serve the template application on Node, then call hello's commands as a program and as an MCP
client:

```sh
cd apps/template && node scripts/run.ts serve node 8080   # its page at http://127.0.0.1:8080/
```

In a second shell, sign in as `alice` with the development issuer and create an app runtime of
the template:

```sh
B=http://127.0.0.1:8080
T=$(curl -s -XPOST $B/auth/dev-login -H 'content-type: application/json' -d '{"user":"alice"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
P=$B/runtimes/alice/guide04
H=(-H "authorization: Bearer $T" -H 'content-type: application/json')
curl -s "${H[@]}" -XPOST $P/api/create \
  -d '{"args":[{"id":"alice/guide04","owner":"alice","application":"org.statewalker.app.template"}]}'
```

Run `greet`, a refused name, a missing job and the count through the JSON API:

```sh
run() { curl -s -w ' HTTP %{http_code}\n' "${H[@]}" -XPOST $P/api/run -d "{\"args\":$1}"; }
run '["org.statewalker.hello/greet",{"name":"Ada"}]'
run '["org.statewalker.hello/greet",{"name":"  "}]'
run '["org.statewalker.hello/greeting-job",{"job":"nobody"}]'
run '["org.statewalker.hello/greetings",{}]'
```

What it answered when this page was written:

```text
{"value":{"message":"Hello, Ada!","count":1}} HTTP 200
{"error":"Invalid arguments: name: Who to greet (1 to 100 characters)"} HTTP 400
{"error":"No greeting job \"nobody\""} HTTP 422
{"value":{"count":1,"last":"Ada"}} HTTP 200
```

The same command as an MCP tool (MCP 2026-07-28: every request names its version and method in
headers and in `_meta`):

```sh
META='"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}'
mcp() { curl -s "${H[@]}" -H 'accept: application/json' -H 'MCP-Protocol-Version: 2026-07-28' -H "Mcp-Method: $1" \
  ${3:+-H "Mcp-Name: $3"} -XPOST $P/mcp -d "$2"; echo; }
mcp tools/list "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{$META}}"
mcp tools/call "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"org_statewalker_hello__greet\",\"arguments\":{\"name\":\"Grace\"},$META}}" org_statewalker_hello__greet
mcp tools/call "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"org_statewalker_hello__greeting-job\",\"arguments\":{\"job\":\"nobody\"},$META}}" org_statewalker_hello__greeting-job
```

`tools/list` names `org_statewalker_hello__greet` with title `Greet` and the token's input as
`inputSchema` (`"pattern":"\\S","maxLength":100,"description":"Who to greet (1 to 100
characters)"`). The two calls answered (`_meta` left out):

```text
{"jsonrpc":"2.0","id":2,"result":{"resultType":"complete","content":[{"type":"text","text":"{\"message\":\"Hello, Grace!\",\"count\":2}"}],"structuredContent":{"message":"Hello, Grace!","count":2}, …}}
{"jsonrpc":"2.0","id":3,"result":{"resultType":"complete","content":[{"type":"text","text":"No greeting job \"nobody\""}],"isError":true, …}}
```

The count went on from 1 to 2: a person's page, an agent and a program all ran the one command,
counted by the one server part. Open the page at the same address and greet from the Hello view
to see the count move again. On every other host the template's scenario runs the same calls,
`GreetingJob { job: "nobody" }` included: `cd apps/template && node scripts/run.ts workerd` (the
testing page of this guide lists the hosts).

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `declare(ID).command` | `command(local, { title, access?, expose?, http?, input?, output?, errors? })` → `CommandToken<A, R, E>` | `packages/core.kernel/src/tokens.ts`, `schema.ts` | prototype |
| `commandToken` | `commandToken(id, { title, … })` | `packages/core.kernel/src/tokens.ts` | today |
| `s.*`, `Infer` | builders returning plain JSON Schema 2020-12, typed | `packages/core.kernel/src/schema.ts` (`./schema` entry) | prototype |
| `CommandAccess` | `"read" \| "write" \| "admin"` | `packages/core.kernel/src/tokens.ts` | today |
| `expose` | `"agent"`, `"mcp"`, `"http"` | `packages/core.kernel/src/tokens.ts` | today |
| `HttpRoute` | `{ method, path }`, `path` with `:name` parameters | `packages/core.kernel/src/tokens.ts` | today |
| `command` | `command(Token, run, { title?, menu? })` | `packages/core.kernel/src/fragment.ts` | today |
| `MenuOptions` | `{ menu, group?, key?, icon?, args?, when?, align?, page?, destructive?, title? }` | `packages/core.kernel/src/fragment.ts` | today |
| `Ctx` | `get`, `t`, `setting`, `runtime`, `workspace`, `caller`, `ask` | `packages/core.kernel/src/fragment.ts` | today (`setting`: prototype) |
| `fail` | `fail(Token, code, data): never` | `packages/core.kernel/src/errors.ts` | today |
| `CommandFailure` | `{ command, code, message, data }` | `packages/core.kernel/src/errors.ts` | today |
| `failed`, `Failed`, `isFailed` | `failed(code, data)`: a declared error as data | `packages/core.kernel/src/errors.ts` | prototype |
| `via` | `command(Token, via(Adapter, "method"), { args?, menu? })` | `packages/core.kernel/src/fragment.ts` | prototype |
| `ctx.command`, `ctx.commands` | `Call<K>`: `(input) => Promise<result>`, `.settle(input)` | `packages/core.kernel/src/fragment.ts`, `calls.ts` | prototype |
| `callOf`, `commandsOf` | the same outside a command, over a `CommandRunner` | `packages/core.kernel/src/calls.ts` | prototype |
| `isFail` | `isFail(e, Token, code?)`: narrows `code` and `data` | `packages/core.kernel/src/errors.ts` | prototype |
| `checked` | input, output, failures, nested-failure rule | `packages/core.app-runtime/src/command-checks.ts` | today |
| `failureStatus` | `invalid-input` 400, `internal` 500, a declared code 422 | `packages/core.app-runtime/src/runtime-cell.ts` | today |
| MCP server | `POST <prefix>/mcp`: `tools/list`, `tools/call` | `packages/core.app-runtime/src/edge/mcp.ts` | today |
| JSON API, HTTP commands, OpenAPI | `POST <prefix>/api/run`, `POST <prefix>/commands/<id>`, `<prefix>/http/<fragment>/<path>`, `GET <prefix>/.well-known/openapi.json` | `packages/core.app-runtime/src/edge/edge.ts` | today |
| failure body and typed responses | `{ error: { code, message, data } }`, MCP `outputSchema` and `structuredContent` for failures, OpenAPI `400`/`422`/`500` | ADR fragment-declaration-api, point 10 | planned |
| `tags` | dot-hierarchy tags on a token; scopes as selectors | ADR tokens-for-external-agents | planned |
