---
description: "Declaring fragments, the server part, jobs, keyed instances, the workspace, the runtime's services, access and storages."
---

# core.sdk reference

The detail behind [`@statewalker/core.sdk`](../../packages/core.sdk/README.md). The [fragment guide](../guide/README.md) teaches the same subjects step by step.

## Tokens and keys

A key is `<fragment id>/<local key>`, such as `org.example.counter/add`. `declare(ID)` writes the id once and builds every key from it:

| Call | Makes |
| --- | --- |
| `command(name, spec)` | A command's token |
| `adapter<Api>(name)` | An adapter's token |
| `change(name, …)` | A change others can listen to |
| `view(name)` | The token of a resource's view, `<id>.<name>` |
| `viewObject(name, …)` | A view object type's token |
| `key(name)` | The plain key |

The functions behind it, `commandToken`, `adapterToken`, `viewToken` and `changeToken`, take the whole key. `splitKey` and `ownsKey` read a key; `toolName` and `commandOfTool` convert between a command's id and its name as an agent's tool.

### A command's token

| Field | Meaning |
| --- | --- |
| `title` | What people see in menus and agents see in tools |
| `description` | What it does and when to use it, in a sentence or two |
| `categories` | One broad name people read, such as `"Files"` |
| `tags` | Groups in a dot hierarchy: `git.write.branches` is under `git`. [Which to choose](command-tags.md) |
| `keywords` | Other words people use for it |
| `access` | The level it needs: `"read"`, `"write"` (the default) or `"admin"` |
| `expose` | Who may call it besides people and fragments: `"agent"`, `"mcp"`, `"http"` |
| `http` | `{ method, path }`: a route of its own, beside `commands/<id>` |
| `input`, `output` | The schemas of its argument and its result |
| `errors` | A code and a data schema for each failure a caller can act on |

The token is plain data. The handler's types are inferred from it (`ArgsOf`, `ResultOf`, `ErrorsOf`).

### Schemas

A schema is one of:

- an `s.*` builder of `./schema`, or a record of them (read as an object that refuses other properties);
- plain JSON Schema;
- an object of a library that speaks Standard Schema and can give its JSON Schema: zod 4, ArkType, TypeBox, or Valibot through `toStandardJsonSchema`. `s.from(schema, toJsonSchema?)` converts one by hand.

Each is converted once to JSON Schema 2020-12. A refinement or a transform that JSON Schema cannot express is refused when the token is made. Values are checked by the schema's own validator, so a Valibot schema is checked by Valibot. `validate(schema, value)` runs that check, and `validateAsync` waits for an asynchronous one.

`contractProblems(api)` lists the commands of an `api.ts` that miss a title, an output or descriptions. Use it in a contract test.

## Contributions

`defineFragment({ id, title, settings, requires, contributes, … })` takes a list of contributions:

| Contribution | Notes |
| --- | --- |
| `command(Token, run, { title?, menu?, args? })` | `run(ctx, args)`. `menu` is one item or a list |
| `command(Token, via(Adapter, "method"))` | A command that only calls an adapter's method |
| `adapter(Token, forward("method", …))` | The way to the server part, each call made as its caller |
| `adapter(Token, (f) => impl)` | The same, written by hand. `f.server`, `f.instance(key).server`, `f.asRuntime()`, `f.setting(key)`, `f.publish(change, payload)` |
| `provide(…)` | A service on the workspace, a mount, a project or a resource |
| `viewType({ type, title, icon, place, on, fields, data, load, components, actions })` | A kind of view. `on` lists the changes that reload it; `place`, where its views would like to open |
| `setting`, `settingsGroup`, `menu`, `messages` | Settings, menus and texts |

`defineSidecar` declares a sidecar: another fragment's texts in other languages, with that language's asset files.

Rules worth knowing:

- An adapter made with `adapter(…)` always acts for someone. `ctx.get(Token)` uses the call's caller. Outside a call, name them: `handle.getFor(Token, caller)`. A plain `workspace.get(Token)` refuses such an adapter.
- A view's `load` and a fragment's `start` act as the runtime. A view's actions act as the person who pressed the button.
- `fail(Token, code, data)` ends a command with a declared error. Any other thrown error reaches the caller as `internal`, without its details.

### `start`

`start(scope, f)` runs when the runtime has assembled its workspace: at the first call after a wake, and again when a fragment is installed, removed or upgraded. Use it to listen to other fragments or to your own server part (`f.on`), and return a function that stops listening. It must not start long work or wait for a caller. If it throws, the runtime logs the error and continues.

## The server part

`defineServer(methods, { state, workflows })` declares the methods. Each gets a `ServerContext` first:

| Field | What it gives |
| --- | --- |
| `state` | The declared state: `get`, `put`, checked against its schemas on every `put` |
| `storage` | The instance's SQLite database, for tables of your own. Do not touch the platform's tables (`kv`, and those that start with `_`), and give yours distinct names |
| `envelope` | Who calls |
| `access.check` | What the caller may do at a URI |
| `standing()` | How the caller stands on the host, for what all its users share: `"keeper"`, `"person"` or `"visitor"` |
| `files(spec)` | Opens a storage |
| `reopen(spec)` | Opens it anew: what was kept of it is dropped |
| `watch(spec, onChange)` | The host's watcher of a storage; `undefined` where it has none |
| `alarm` | One alarm per instance. When it rings, the method named `alarm` runs |
| `emit(event)` | Tells the runtime half. `emit(changed(Token, payload))` announces a change and reloads the views that listen to it |
| `ask(op, args)` | Asks the runtime half, which answers with its declared `answer` |
| `key`, `instances` | See [Keyed instances](#keyed-instances) |
| `jobs`, `workflows` | See [Long work](#long-work) |
| `objects` | The namespaces of the Durable Object classes the fragment declares |
| `shipped` | The files the application ships for the fragment ([below](#shipped-files)) |
| `bigFiles` | A store on the host for files too big for the instance ([below](#big-files)) |
| `loader` | The host's Worker Loader, for a fragment that declares `bindings: { loader: true }`; `undefined` where the host has none. `loader: "own"` declares one for nothing but the code the fragment ships. With `true`, which is for code that people write or choose too, `get` throws for a visitor whom [no keeper trusts](http-api.md#entering-without-an-invite) |

`failed(code, data)` returns a declared error from a server method. The storage survives sleep and restarts; removing the fragment from a runtime, or the runtime itself, erases it.

The methods given to `defineServer` may include `fetch(ctx, request)`, which returns `{ status, headers, body }`. It answers the requests to `/runtimes/<user>/<name>/fragments/<id>/<path>`, and receives them as data (`ForwardedRequest`), without the caller's token.

`withServer(fragment, server, { version })` pairs a runtime half with its server part.

### Keyed instances

Besides its main instance, a fragment can have one instance per key it chooses: one per document, one per run. Each has the same methods and its own state, storage and alarm.

- The runtime half reaches one with `f.instance(key).server`, a server method with `ctx.instances.get(key)`.
- `ctx.key` is the instance's key, `undefined` in the main one.
- `ctx.instances.keys()` lists them, and `delete(key)` erases one.
- A key has 1 to 128 characters and no `/`.
- Only the fragment itself reaches its keyed instances. They are exported, imported and erased with the main one.
- Workflows and jobs belong to the main instance.

### Durable Object classes

`bindings: { objects: [{ name, module, export }] }` declares a Durable Object class of the fragment, by the module that exports it. On a host that runs the application's Worker, server methods reach it as `ctx.objects.<name>`. On plain Node `ctx.objects` is `undefined`, and the fragment should say what it cannot do there.

### Shipped files

An application can ship files for a fragment's server part, such as the tables of a model: data too large for its code. They are in the application's folder `shipped/<fragment id>/`, and the builds take them to every host.

A fragment that declares `bindings: { shipped: true }` reads its own files, and no other fragment's:

```ts
const manifest = await ctx.shipped?.read("model/manifest.json");
const part = await ctx.shipped?.read("model/table-0.bin", { offset: 4096, length: 1024 });
```

- `read` answers the bytes, or `undefined` when the application ships no such file. `ctx.shipped` itself is `undefined` on a host with no shipped files.
- `ctx.shipped` is the same object on every call of every instance in an isolate, so a `WeakMap` keyed by it can keep what was made of the files.
- A file has at most 25 MB, Cloudflare's limit. A host may read a whole file to answer a part of it, so cut files that are read in parts into small ones.
- For a page that runs in the tab, they are served beside the page, to anyone who can open it. They must hold no secret.

## Big files

A fragment that declares `bindings: { bigFiles: true }` has a store on the host for files that do not fit its instance, such as a map of a country: R2 on Cloudflare, workerd's and CellB's own R2 elsewhere, in the host's data folder or the browser's storage. Server methods reach it as `ctx.bigFiles`, a Workflow as `this.env.bigFiles`:

```ts
const info = await ctx.bigFiles?.put("fonts/Noto Sans/0-255.pbf", bytes, { license: "OFL" });
const head = await ctx.bigFiles?.read("maps/paris.pmtiles", { offset: 0, length: 16384 });

const upload = await files.begin("maps/paris.pmtiles");
const parts = [await files.putPart("maps/paris.pmtiles", upload, 1, first) /* , … */];
await files.complete("maps/paris.pmtiles", upload, parts);
```

- The files are the fragment's on this host: every app runtime and every user has the same ones, and removing an app runtime leaves them. The fragment decides who may read, add and delete them, and keeps nothing private there.
- A file written in parts can't be read before `complete`. All parts but the last have one size, from 5 to 64 MiB. `read` answers at most 64 MiB.
- `ctx.bigFiles` is `undefined` for a fragment installed at run time, and on Cloudflare where the deployment names no bucket (the build's `bucket`).

`@statewalker/core.sdk/big-files` has the Workflow that downloads a file of the web into the store, as a [job](../../packages/core.sdk/README.md):

```ts
import { Download } from "@statewalker/core.sdk/big-files";

const server = defineServer(
  {
    fetchMap: async (ctx, url: string) =>
      ctx.jobs?.start(Download, { title: "Map", params: { url, to: "maps/world.pmtiles" } }),
  },
  { workflows: { download: Download } },
);
```

- Each part is a step: a broken connection repeats that part, and a host that starts again goes on with the missing ones. One part is in memory at a time.
- A source that changes meanwhile ends the download, and a download that fails or is cancelled leaves nothing. `texts` gives the reasons in the person's language.
- `writePlan(files, name, ranges, front)` notes which ranges of the source to take, and what to put before them; the download given it as `plan` takes only those. That is how a region is cut out of a map of the world.
- `download(env, step, id, params)` is the same in a Workflow that does more. Such a Workflow gives a static `cancelled` that calls `dropDownload`, for a job cancelled while it rests.
- The host sends the requests. A fragment that takes addresses from people decides which ones to allow.

## Long work

A workflow is a function whose steps survive a restart: a finished step is not run again.

```ts
import { workflow, type WorkflowRun } from "@statewalker/core.sdk";

const remind = workflow(async ({ payload, step, server, job }: WorkflowRun<{ by: number }, Server>) => {
  await step.sleep("wait", "1 minute");
  const count = await step.do("add", () => server.add(payload.by));
  await job?.progress({ done: 1, total: 1 });
  return { count };
});
```

`Server` is the type of the server part's methods, which the steps call. `defineServer(methods, { workflows: { remind } })` declares the workflow. `workflowOf(ctx, remind)` then gives Cloudflare's Workflow API (`create`, `get`, `status`, `pause`, `resume`, `terminate`, `sendEvent`). A workflow's name identifies its running instances, so renaming one abandons them.

### Jobs

`ctx.jobs.start(remind, { title, params })` starts a workflow as a **job**: people see it in the Jobs list, follow it and cancel it. With `resources` (the URIs of the files and folders it works on), the explorer shows its progress there.

- A job acts as the person, or the agent, who started it.
- `job.progress(…)` and `job.log(…)` report. `job.signal` aborts when someone cancels.
- `job.waitOn(kind, wait)` marks the job as waiting for a person while `wait` runs: `"request"`, `"ask-user"` or `"approval"`.
- A cancelled job starts no further step.

The runtime's `Jobs` service lists, reads and cancels them, each call as its caller.

### Steps that need the runtime

A workflow runs beside the server part, not in the runtime. For a project's files or another fragment's adapters, declare a function under the fragment's `steps`. The workflow calls it with `this.env.runtime(name, …args)`, which needs the longer form of a workflow: a class that extends `WorkflowEntrypoint`, with `run(event, step)` ([the server part](../guide/02-server-part.md) shows one). The function runs in the runtime, for the job's starter, and is refused if they are no longer a member. It cannot run commands for them, because the starter's token is not kept. A step cut by a restart counts as a failed attempt: give it retries, and make it safe to run twice.

### Jobs of another kind

A fragment whose long work is not a workflow can still show it in the Jobs list: from its `start`, it gives the runtime's `Jobs` a `JobSource` (`list`, `get`, `cancel`, `onChange`) with `Jobs.provide(source)`. A fragment can provide only its own jobs.

## The workspace

```
workspace://<runtime>
 ├─ mount://<name>             where a storage attaches
 │   └─ resource://<mount>/…   a file or a folder
 └─ project://<name>           a folder with .project/manifest.json, or a declared one
```

- A **mount** is declared as `{ name, title?, mountPoint?, files: { backend, root? } }`. Its resources are under `resource://<mountPoint or name>/`.
- A **project** is found by its manifest, or declared in the runtime's configuration. `resource.project` is the project that holds a resource.
- An adapter is looked up on the resource first, then on its mount, then on the workspace. A project's lookup goes on to the workspace; a resource's does not pass through its project. On one level, only the providers that take the file's type or name ending count, and the highest priority wins.
- `parseUri`, `parentUri`, `childUri`, `pathIn`, `nameOf` and `mimeOfName` read and build URIs. A URI is an address: `#`, `?` and `%` of a name are escaped in it (`why?.md` is `resource://notes/why%3F.md`), and a path holds names as they are. Go from one to the other with `childUri` and `pathIn`; do not join or cut them by hand.

The names from before mounts and projects were separated still work for one release and are marked deprecated in the types: `ProjectDeclaration`, a workspace's `projects` option, `RuntimeApi.addProject`, `updateProject` and `removeProject`.

A page has a workspace too: `attachWorkspace(snapshot, link, halves)` builds it from what the runtime sends, and `apply(event)` keeps it current. `proxyCommand` runs a runtime's command from there.

## The runtime's services

Reached with `ctx.get(Token)`:

| Token | Service |
| --- | --- |
| `Settings` | Values by scope: project, mount, workspace, profile, application, feature, fragment default. The first one set wins |
| `Vault` | Secrets, sealed. Settings hold a reference, `vault:<key>`; `fill(value)` replaces references with the secrets, and fails while the vault is locked |
| `Content` | A resource's bytes |
| `Texts` | The texts of the user's language. `ctx.t(key, english, params)` is the short form |
| `Views` | Open, update, reload and close views. `connections(user)` says whether anyone is there to answer |
| `Access` | What a caller may do at a URI; `run`, a command run with every check; `covers(from, to)`, whether everyone who may read `to` may read `from` |
| `Projects` | The projects a caller can see |
| `Jobs` | Running and finished jobs |
| `Members` | Who may open the application: `list` (the owner, then users and teams with their level), `set` and `remove`, for an admin's own token and never an agent's, and `onChange`, which also hears members' pages come and go |
| `AgentGate` | Provided by one fragment: what a tool call (MCP, or the runtime's `tool` method) passes before it runs. A direct `run` does not pass it. What `pass` answers is called once the call ended |
| `Peers` | Provided by one fragment: which peers may reach the runtime |
| `PageFiles` | Storages that only the page holds |

`scope.runtime` (`RuntimeApi`) changes the runtime: `addMount`, `updateMount`, `removeMount`, `run`, `backends`, `principal`, `member`, and `proposeInstall`, which asks the owner to install fragments and installs nothing. A write to the owner's profile (a setting with the `user` scope, a secret, a mount outside the runtime) needs the owner's own call.

### Questions to a person

`scope.ask`, when it is present, asks the person behind the call and waits for the answer. A `Question` has a title, a message and the fields it asks for; with no fields it is a yes or no. The command may be run again from its start to receive the answer, so ask before you change anything.

## Applications

`newCatalog(applications, fragments)` checks the list and refuses a missing requirement. An `Application` has:

| Field | Meaning |
| --- | --- |
| `id`, `version`, `title`, `fragments` | What it is and what it runs |
| `features` | Groups of fragments and settings |
| `settings` | Values for its fragments' settings |
| `branding` | `title`, `accent`, `logo`, `favicon`, `tokens: { light, dark }`, `fonts`, `runtimeBadge`, `greeting`, `personal` |
| `frame` | How the page is arranged: `workbench` (the default: menus, an icon bar, views around the documents) or `assistant` (a column of names, a conversation in the middle, what it opens beside it) |
| `layout` | The views the page opens, in order, each with its area. `column` lists a view in the assistant's column |
| `places` | The places that group its views, each with its name, icon and views; the page shows one at a time. Without them all views stand together. `takes` adds the views whose command has one of these tags. `STANDARD_PLACES` and `VIEW_GROUPS` are the usual ones |
| `messages` | Texts of the `system.*` fragments, reworded. Texts about the vault, consent, access, grants and permissions are protected: they can be translated, not reworded |
| `hosting` | `crossOriginIsolated`, for pages that need shared memory. `hostingHeaders` gives the headers a host sends |

## Access

Three entries, so that only code that signs or checks a signature loads the cryptography.

### Levels, roles and path rules: `./access`

| Role | Level | May |
| --- | --- | --- |
| viewer | `read` | read |
| editor | `write` | read and change |
| owner | `admin` | everything, including who has access |

A `PathRule` is `{ path, mode, user?, role?, agent? }`. `path` is a URI (it and everything below) or a pattern with `*` and `**`; `mode` is `hidden`, `read` or `write`. `pathAccess(rules, subject, defaults?)` returns a function from a URI to what the subject may do there.

- The most specific rule that names the subject wins.
- A rule narrows a level and never raises it.
- A rule with `agent: true` applies to agents only. An agent never may more than its user.
- A fragment's default rules only narrow. An owner's rule for the same audience, on that path or below it, sets a default aside.

`redact(value, visible)` removes hidden URIs from a value before it leaves the runtime. `covers(rules, defaults, from, to)` answers for all subjects at once, and says no when unsure.

### Tokens: `./access/tokens`

```ts
import { asAgent, authorize, bearer, issueToken, onlyReading, withinFiles } from "@statewalker/core.sdk/access/tokens";

const token = issueToken(secretKeyHex, "alice");
const agent = asAgent(token, "assistant"); // runs only commands exposed to agents
const held = withinFiles(agent, ["notes/guide", "work/**/*.md", "!work/drafts"]); // and reaches only these files
const planning = onlyReading(agent); // and writes nothing, whatever alice may do

const user = authorize(bearer(request), publicKeyHex, {
  runtime: "alice/notes",
  owner: "alice",
  operation: "run",
  needs: "read",
  command: { id: "system.files/read", access: "read", expose: ["agent"] },
  rights: { bob: "read" },
});
```

A token says who its user is, which teams they belong to and when it expires. Whoever holds it can narrow it (`attenuate`, `asAgent`) without the key, and nobody can widen it: rights or teams claimed in an added block count for nothing. A block added with a regular expression (`.matches()`) makes the token invalid. `authorize` throws an `AuthError`: 401 for a token that is missing, forged, expired or revoked, 403 for one that is not allowed. `authorized` also returns the teams and the agent. `withinFiles` holds an agent to chosen files (`<project>/<path>`, with the masks `*`, `?` and `**`, and `!` first to leave some out): every other file is hidden from it, in commands, searches, file tools and the jobs it starts, and the folders on the way to a chosen file can only be listed. Narrowed twice, it reaches what both choose. `onlyReading` makes an agent that only reads: every call that needs more is refused, and it writes no file, though its user may (`agentOf(agent).reads`). The files travel in the agent's name (`principal().agent`), which `agentOf` of `/access` takes apart for a person to read. It holds what is reached by a file's address: what a command answers from other data (a list of chats, say) is up to that command. `forRuntime` narrows a token to one runtime, as the edge does before a runtime gets it; the same token and runtime always give the same result. `authorizeProfileWrite` accepts only the owner's own token. `revocationId` names a token so that it, and all those narrowed from it, can be revoked.

### Peers: `./access/peer`

A host that has identified a peer of a mesh passes this on to its Worker in a signed header. `attestPeer(request, peer, secret)` signs the peer, the method, the path with its query and an expiry 30 seconds ahead; `attestedPeer(request, secret)` checks it. The [HTTP entry](http-api.md#peers) uses it, so a request from outside cannot claim to be a peer.

## Storages: `./files`

| Function | Does |
| --- | --- |
| `registerFilesBackend(name, open)` | Adds a kind of storage. `open(spec, ctx)` returns a `FilesApi`; `ctx.storage` is the instance's own SQL storage |
| `filesBackends()` | The names registered |
| `openFiles(spec, ctx)` | Opens the storage a mount declares |
| `pagedList(files)` | `list` for a webrun-files-rpc server: pages of up to `LIST_PAGE` entries, the folder read once for them all; a page is answered after 5 s with what it has. With `namesFirst`, a storage may leave out the sizes and dates it takes long to tell |
| `readsAhead(rpc)`, `quickReads(rpc)` | A webrun-files-rpc server and its client that read a small file in one call: the open's answer brings the first chunks. Each works with a plain other half |
| `registerFilesWatcher(name, watch)`, `watchFiles` | Notices changes made outside the runtime |

| Name | Storage | Registered by |
| --- | --- | --- |
| `sqlite` | The runtime's own database | core.host, on every host |
| `memory` | The runtime's memory: empty again after it slept | core.host, on every host |
| `node` | A directory | [core.host.node](../../packages/core.host.node/README.md) |
| `opfs`, `local` | The browser's private storage; a folder the user picked | [core.host.browser](../../packages/core.host.browser/README.md) |
| `s3` | A bucket | [system.s3](../../fragments/system.s3/README.md) |

A person mounts a storage through its kind: [system.files](../../fragments/system.files/README.md)' `StorageTypes` says what its form asks for.

A mount with `shows: { folders, reads? }` holds no files of its own: it shows folders of other mounts in another way, such as an old version of one. It is read-only. A caller reads a path of it when they may read the same path in every folder of `folders`, and everything in `reads`. Anyone allowed to run the command that mounts it may do so, also where only the owner changes mounts. It stays out of the owner's profile and of exports, goes when a folder it shows is unmounted or moved, and `workspace.storages()` leaves it out of `workspace.mounts()`.

## Views and the page's half

`./a2ui` describes views as [A2UI](https://a2ui.org/) components; it draws nothing. It also holds the views fragments share: `Editor`, which every editing fragment provides, with `editorRef`, `editorHead` and `watchesOwn`.

`./client` is the contract of `client.ts`: the module exports `activate(renderer)`, and adds components, surfaces and page items to the `ClientRenderer`. Each component gets a `ClientContext`: `run` for commands, a resource's bytes, translated texts, `request` for the HTTP routes of a fragment's server part, and `narrow`, a link under a narrowed token. `draftText` ties a text box to a view's draft field.

`./views` holds the types of view objects. It is a separate entry because its `View` is not the main entry's `View`, which is an adapter that opens a resource.
