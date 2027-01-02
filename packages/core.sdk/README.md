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
| `./access/passkey` | Passkeys that let a new browser open a person's name: what one signs, and the host's check (`passkeyChallenge`, `passkeyProved`) |
| `./access/peer` | A host's signed word for a peer it has identified (`attestPeer`, `attestedPeer`) |
| `./archive` | What an installable fragment's archive holds, and the recipe every tool that builds one follows (`definitionFacts`, `archiveFiles`, `clientStyles`, `fragmentManifest`, `checkRelease`), and what a host reads of one (`readManifest`, `archiveOf`) |
| `./big-files` | The Workflow that downloads a big file into the host's store for them (`Download`, `writePlan`): [Big files](../../docs/reference/core.sdk.md#big-files) |
| `./fragment.schema.json` | The JSON Schema of an archive's `fragment.json` |
| `./files` | The kinds of storage a host can open (`registerFilesBackend`, `openFiles`, `registerFilesWatcher`), listings in long pages (`pagedList`), and small files read in one call (`readsAhead`, `quickReads`) |

[The core.sdk reference](../../docs/reference/core.sdk.md) describes each of them.

## Requires

- Any JavaScript runtime. `./access/peer` and `./access/passkey` also need Web Crypto.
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
await app.run(Add, { by: 0 }); // throws invalid-input: "Invalid arguments: by: How much to add"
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

![The parts of an application: a page, agents and programs reach the app runtime through the edge; view objects and commands in the runtime use adapters, which fragments attach to the workspace, its projects, mounts and resources; each fragment's adapters call its own Durable Object over RPC](../../docs/diagrams/core/parts.svg)

| Part | What it is | Where it runs |
| --- | --- | --- |
| **App runtime** | One application of one user: its fragments, its files, its open views and who may use it | A Durable Object |
| **Fragment, runtime half** | The views, commands, adapters, settings and texts it contributes: `index.ts` | In the app runtime, beside those of the other fragments |
| **Fragment, server part** | Its data and its long work: `server.ts` | A Durable Object of its own, one per runtime |
| **Fragment, client half** | React components, when the standard ones are not enough: `client.ts` | In the page |
| **Contract** | The tokens and types the halves and the other fragments share: `api.ts` | Imported by all of them |

### The workspace and its adapters

What people work on is a tree. The **workspace** holds **mounts**, where storages attach, and **projects**, which are folders with a manifest. A mount holds **resources**, its files and folders. Each has a URI and is a handle that code can ask for an adapter.

An **adapter** is a typed object that a fragment attaches to one of these levels. This is how a fragment adds a capability to something it did not create: a file gets an outline because the markdown fragment is installed.

![Adapters on the workspace, a project, a mount and a resource: Outline calls FileContent and FileContent calls ProjectFiles directly; RecentNotes and ProjectFiles call their own fragments' Durable Objects over RPC](../../docs/diagrams/core/adapters.svg)

- **Adapters call each other directly.** They live in the same runtime, so a call from one to another, also to another fragment's, is an ordinary method call. `Outline` asks the same file for its `FileContent`, by token. It does not know which fragment answers.
- **An adapter calls its own server part over RPC.** What must last is in the fragment's Durable Object, and only the fragment's own adapters reach it. `ProjectFiles` is such a gateway. Another fragment that needs those files uses `ProjectFiles`, never the object behind it.
- **A lookup goes up the tree.** A resource asks its mount, and a mount or a project asks the workspace. On one level, a provider can be limited to some file types, and the highest priority wins.

In code, the two kinds of adapter look like this:

```ts
contributes: [
  // computes from another adapter of the same resource
  provide(Outline, {
    level: "resource",
    mime: ["text/markdown"],
    create: (resource) => ({
      headings: async () => headingsOf((await resource.require(FileContent).text()) ?? ""),
    }),
  }),
  // passes its calls to the fragment's own server part, as the caller
  adapter(RecentNotes, forward("list", "opened")),
],
```

### Commands, view objects and the page

A **command** is an action with a checked input and result. A button, an agent, a program and another command run the same one, and each may do only what its caller may do.

A **view object** is one open view. It lives in the runtime and holds the state of the user interface: the data it loaded and the fields people type in. It describes itself with [A2UI](https://a2ui.org/) components, which are data. The page draws them and sends back actions. Both use adapters only, and know nothing of server parts.

![One click: the page sends an action over A2UI, the view object runs a command, the command calls an adapter, the adapter calls the server part over RPC, the server part announces the change, the view object loads again, and every page gets the difference over A2UI](../../docs/diagrams/core/views.svg)

1. Someone presses a button. The page sends the action to the view object.
2. The view object runs a command.
3. The command calls an adapter.
4. The adapter calls its fragment's server part, which stores the new data and announces the change with `emit(changed(...))`.
5. The runtime passes the change on to the open views. An adapter that changes data without a server part publishes the change itself.
6. Each view object that listens to this change loads its data again.
7. Every page that shows the view gets the difference, and draws it.

An agent takes the same way from step 2, so a page shows at once what an agent did.

### Rules

- **Everything is found by token.** A token is a typed id such as `org.example.counter/add`. Fragments import each other's `api.ts` and never each other's code.
- **Declarations are data.** `contributes` is a list that can be read without running the fragment. The runtime builds menus, agents' tools and the HTTP API from it.
- **A call carries its caller.** `ctx.get(Token)` returns an adapter made for the person or agent behind the call, and the server part sees who that is. Acting as the runtime itself has to be written out: `f.asRuntime()`.
- **Checks are at the edges.** The runtime checks a command's input and result against its schemas, and the state checks every `put`. A handler gets data of the type it declared.
- **A bundle carries only what it uses.** `./access` and `./files` are apart from the fragment model, and only `./access/tokens` loads the cryptography.

[The parts and how they talk](../../docs/architecture.md) continues with keyed instances, workflows and where a server part can run.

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
- Used by: [`core.host`](../core.host), [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.shell.browser`](../core.shell.browser), [`devkit.app.node`](../devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.development`](../../fragments/org.statewalker.development), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.document-tools`](../../fragments/org.statewalker.document-tools), [`org.statewalker.drawing`](../../fragments/org.statewalker.drawing), [`org.statewalker.extractions`](../../fragments/org.statewalker.extractions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.floor-plan`](../../fragments/org.statewalker.floor-plan), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.hello`](../../fragments/org.statewalker.hello), [`org.statewalker.household`](../../fragments/org.statewalker.household), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.image-tools`](../../fragments/org.statewalker.image-tools), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives), [`org.statewalker.maps`](../../fragments/org.statewalker.maps), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.pdf-tools`](../../fragments/org.statewalker.pdf-tools), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.research`](../../fragments/org.statewalker.research), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.sql-pages`](../../fragments/org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../../fragments/org.statewalker.sql-tables), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.svg`](../../fragments/org.statewalker.svg), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.transcripts`](../../fragments/org.statewalker.transcripts), [`org.statewalker.translate`](../../fragments/org.statewalker.translate), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`org.statewalker.workers`](../../fragments/org.statewalker.workers), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.fragments`](../../fragments/system.fragments), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.members`](../../fragments/system.members), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
