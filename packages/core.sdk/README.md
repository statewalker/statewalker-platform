# @statewalker/core.sdk

What you write a fragment with. A fragment is a feature of an application (an editor, a chat, a file explorer), and this package gives you the functions to declare its commands, views, settings and stored data, the typed tokens other fragments find them by, and the workspace of files they work on. It needs no host and no UI library, so the same fragment runs in Node, in a Worker and in a browser tab.

## Provides

| Entry | What you use it for |
| --- | --- |
| `.` | Declare a fragment (`defineFragment`, `command`, `adapter`, `viewType`, `setting`, `provide`), its server part (`defineServer`, `workflow`) and its application (`newCatalog`); reach the workspace (`Workspace`, `Mount`, `Project`, `Resource`) and the runtime's services (`Settings`, `Vault`, `Views`, `Access`, `Jobs`) |
| `./schema` | Describe data: `s.string()`, `s.object({ … })` and the other builders, which are plain JSON Schema with TypeScript types; `declare(ID)`, which builds a fragment's tokens from its id |
| `./a2ui` | Describe a view: `text`, `row`, `column`, `list`, `field`, `button`, `image`, `act`, `bind`; and `Editor`, the view every editing fragment provides |
| `./views` | The types of view objects: `View`, `ViewType`, `ActionContext`, `ViewRef` |
| `./client` | The contract of a fragment's client half, the React or DOM components it adds to the page: `ClientModule`, `ClientRenderer`, `ClientContext` |
| `./access` | Who may do what: roles, levels and path rules (`levelOf`, `pathAccess`, `redact`, `AuthError`) |
| `./access/tokens` | Session tokens: issue, narrow and check them (`issueToken`, `attenuate`, `asAgent`, `authorize`) |
| `./access/peer` | A host's signed word for a peer it has identified (`attestPeer`, `attestedPeer`) |
| `./files` | The kinds of storage a host can open (`registerFilesBackend`, `openFiles`, `registerFilesWatcher`) |

[The core.sdk reference](../../docs/reference/core.sdk.md) describes each of them.

## Requires

- Any JavaScript runtime. `./access/peer` also needs Web Crypto.
- `@statewalker/webrun-files` (the interface of a storage), `@statewalker/webrun-views` (view types and the A2UI builders), `@cfworker/json-schema` (checks the `s.*` schemas) and, for `./access/tokens` only, `@statewalker/webrun-biscuit` ([Biscuit](https://www.biscuitsec.org/) tokens).
- No schema library. If you prefer Valibot, zod 4 or ArkType to `s.*`, add it to your own fragment: every place that takes a schema accepts theirs.

## Use

### Declare a fragment

This fragment keeps a count. People, agents and other fragments add to it with one command.

Its contract, `api.ts`, is the only file other fragments import:

```ts
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.example.counter";
const { command, adapter } = declare(ID);

export const Add = command("add", {
  title: "Add to the count",
  expose: ["agent", "mcp"], // agents may run it too
  input: { by: s.integer({ minimum: 1, description: "How much to add" }) },
  output: s.integer(),
});

export interface CounterApi {
  add(by: number): Promise<number>;
}
export const Counter = adapter<CounterApi>("counter");
```

Its server part, `server.ts`, holds the data. It has a storage of its own that survives restarts:

```ts
import { defineServer, type ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";

const state = { count: s.integer({ default: 0 }) };

export const server = defineServer(
  {
    add({ state: stored }: ServerContext<typeof state>, by: number) {
      const count = stored.get("count") + by;
      stored.put("count", count);
      return count;
    },
  },
  { state },
);
```

Its runtime half, `index.ts`, connects the two:

```ts
import { adapter, command, defineFragment, forward } from "@statewalker/core.sdk";
import { Add, Counter, ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Counter",
  contributes: [
    adapter(Counter, forward("add")), // the way to the server part
    command(Add, (ctx, { by }) => ctx.get(Counter).add(by)),
  ],
});
```

To run it, pair the halves and give them to a host. In a test:

```ts
import { withServer } from "@statewalker/core.sdk";
import { testApplication } from "@statewalker/core.host.node/testing";

const app = await testApplication([withServer(counter, server, { version: "1.0.0" })]);
await app.run(Add, { by: 2 }); // 2
await app.run(Add, { by: 3 }); // 5
await app.run(Add, { by: 0 }); // throws: "by" is at least 1
```

The [fragment guide](../../docs/guide/README.md) continues from here: views, settings, long work, tests.

### Describe an application

An application is a list of fragments. A catalog holds the applications and the fragments a host can run:

```ts
import { newCatalog } from "@statewalker/core.sdk";

export const catalog = newCatalog(
  [{ id: "counting", version: "1.0.0", title: "Counting", fragments: [ID] }],
  [withServer(counter, server, { version: "1.0.0" })],
);
```

### Limit what someone sees

A path rule hides or narrows a part of the files, for a person, a team, a role or for agents:

```ts
import { pathAccess } from "@statewalker/core.sdk/access";

const access = pathAccess([{ path: "resource://notes/private", mode: "hidden", role: "viewer" }], {
  user: "bob",
  level: "read",
});
access("resource://notes/private/plan.md"); // "hidden"
access("resource://notes/todo.md"); // "read"
```

### Add a kind of storage

A host or a fragment registers a storage under a name; a mount declared with that name then opens it:

```ts
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

// opened by a mount declared as { name: "docs", files: { backend: "disk", root: "/srv/docs" } }
registerFilesBackend("disk", ({ root }) => {
  if (!root) throw new Error('The "disk" storage needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});
```

## Architecture

A fragment has up to three halves, each built and loaded on its own. They share only `api.ts`.

```
        api.ts: tokens and types, imported by every half and by other fragments
           │                      │                         │
     client.ts               index.ts                  server.ts
     the page                the app runtime           the fragment's own instance
     draws custom   ◄─A2UI─  views, commands,  ─RPC─►  data, long work
     components              adapters                  (a Durable Object)
```

- **Everything is found by token.** A token is a typed id such as `org.example.counter/add`. A fragment contributes values under its tokens to the `Registry`; a caller asks for a token and gets whichever fragment provides it. Fragments never import each other's code, only each other's `api.ts`.
- **Declarations are data.** `contributes` is a list that can be read without running the fragment. The runtime builds menus, agents' tools and the HTTP API from it.
- **A call carries its caller.** `ctx.get(Token)` returns an adapter made for the person or agent behind the call, and the server part sees who that is. Acting as the runtime itself has to be written out: `f.asRuntime()`.
- **The workspace is a tree of handles**: the workspace, its mounts (where storages attach), projects (folders with a manifest) and resources (files and folders), each named by a URI. Fragments attach adapters to any level, and a lookup walks up the tree until one answers.
- **Checks are at the edges.** A command's input and result are checked against its schemas by the runtime, and stored state on every `put`. A handler gets data of the type it declared.

Inside the package, `./access` and `./files` are kept apart from the fragment model, and only `./access/tokens` loads the cryptography, so a fragment's bundle carries only what it uses.

The parts of a fragment and the rules between them are drawn in [the parts and how they talk](../../docs/architecture.md).

## Test

`pnpm test`, on Node:

- **The model**: how adapters are found by level, file type and priority; mounts, projects and URIs; the registry as fragments come and go; what a client gets when it attaches.
- **Declarations**: schemas from `s.*`, plain JSON Schema, Valibot and zod; refused inputs and declared errors; HTTP routes that clash; stored state; and, in `pnpm typecheck`, the types a handler gets from its token.
- **Access**: tokens that expire, are narrowed or revoked; an agent never exceeding its user; the most specific path rule winning and never widening a right.
- **Boundaries**: the package imports only its declared dependencies, and only `./access/tokens` imports the token library.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Model**, layer 1 of 7: the fragment format, the registry, the workspace, access and the files registry; no host, no UI.

- Builds on: nothing.
- Used by: [`core.host`](../core.host), [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.shell.browser`](../core.shell.browser), [`devkit.app.node`](../devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.hello`](../../fragments/org.statewalker.hello), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
