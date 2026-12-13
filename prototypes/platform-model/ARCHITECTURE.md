# Architecture: how fragments register adapters and call each other

A fragment (a plugin) adds to the workspace in two ways:
- **Adapters:** capabilities attached to a workspace, a project or a resource.
- **Commands:** named actions that the outside (the page, an agent) can run.

All fragments put both into **one table, the `Registry`**. A fragment never imports another fragment and never calls another fragment's instance. It asks a *handle* (a workspace, project or resource) for an adapter by its string id. The registry decides which fragment answers. The only thing a fragment calls directly is its own server half.

This document describes the prototype as it is on branch `prototype/platform-model`. The files are `src/adapters.js`, `src/fragment.js`, `src/runtime.js` and `src/workspace.js`. The fragments in `app/` are the examples.

## The shape

```
                         app runtime (one per user and application)
┌──────────────────────────────────────────────────────────────────────────────┐
│  Registry  ── providers: {id, level, mime, priority, view, source, create}   │
│            ── commands:  {id, source, title, run}                            │
│                                                                              │
│  workspace://w ───────── Adaptable, level "workspace"                        │
│    └ project://notes ─── Adaptable, level "project",  options {files: …}     │
│        └ resource://notes/a.md ─ Adaptable, level "resource", mime by ext    │
│                                                                              │
│  contribute(fragment) for each fragment of the application                   │
└──────────────┬───────────────────────────────────┬───────────────────────────┘
               │ f.call (files fragment only)      │ f.call (markdown only)
               ▼                                   ▼
   files fragment instance               markdown fragment instance
   (own DO / cell, own kv,               (own DO / cell, own kv)
    ctx.files(spec) → FilesApi)
```

- **The app runtime** holds the registry, the workspace tree, and the adapter objects that fragments create. All adapter code runs here, in one process.
- **A fragment instance** is one Durable Object, or one CellB cell, per pair of app runtime and fragment. It hosts the fragment's `server` methods and its own storage, and it wakes only when its own fragment calls it.

## A fragment is one object with four parts

```js
export default defineFragment({
  id: "org.example.markdown",
  settings: { theme: "plain" },                 // defaults, read as "<fragment-id>/<key>"
  server:   { opened(ctx, uri) {…} },           // runs in the fragment instance
  adapters: [{ id, level, mime, view, priority, create(handle, f) }],
  commands: { "markdown/save": { title, run(scope, args) } },
});
```

An adapter is declared as data, plus one factory:

| Field | Meaning |
|---|---|
| `id` | `"<owner>/<name>"`, such as `files/content` or `markdown/outline`. A plain string, so it survives bundling and RPC. |
| `level` | `workspace`, `project` or `resource`: the kind of handle it attaches to. |
| `mime` | A condition on the resource: `["text/markdown"]`, `["image/*"]`. Without it, the adapter matches every handle of its level. |
| `priority` | Higher wins when several providers match. The default is 0. |
| `view` | The adapter is reachable as `resource+<view>://…`, and its object has `open(params)`. |
| `create(handle, f)` | Returns a plain object with methods, or `undefined` to decline for this handle. |

## Registration: the runtime contributes, the fragment does not

A fragment has no `init` and never touches the registry itself. When the app runtime builds (`RuntimeCell.#build`), it creates one `Registry` and one `Workspace`. It adds its own adapters (`runtime/settings`, the vault). Then it calls `contribute(registry, fragment, link, scope)` for each fragment in the application:

```js
const f = {
  id: fragment.id,
  call: (method, ...args) => link(method, args),     // this fragment's own instance
  setting: (handle, key) => handle.require("runtime/settings").get(`${fragment.id}/${key}`),
};
for (const a of fragment.adapters ?? [])
  registry.add({ ...a, source: fragment.id, create: (h) => a.create(h, f) });
for (const [id, c] of Object.entries(fragment.commands ?? {}))
  registry.addCommand({ id, source: fragment.id, title: c.title,
                        run: (args) => c.run({ ...scope, f }, args ?? {}) });
```

- **Each fragment gets its own `f`.** `link` is bound to the instance named `<app-id>/<fragment-id>`, so `f.call` can reach only that fragment's own server. A fragment can't address another fragment's instance.
- **Every entry carries `source: fragment.id`.**
  - Removing a fragment calls `registry.removeSource(id)`, which takes away its adapters and its commands together.
  - Installing a fragment into a running runtime calls `contribute` again on the live registry.
  - The fragment instance's data is kept after removal.
- **A command's `scope` is `{ workspace, runtime, f }`.**
  - `runtime` offers `addProject`, `run` and `backends`.
  - The command sees the workspace, to resolve URIs, but not the registry.

## Lookup: `handle.get(id)` walks up the tree

`Workspace`, `Project` and `Resource` all extend `Adaptable`. Each one has a level, a URI, a parent and the shared registry. `get(id)` works like this:

1. `registry.match(handle, id)` keeps the providers with the handle's level, the requested id and a matching MIME type, highest priority first.
2. It calls `create(handle)` on each provider in turn. The first result that isn't `undefined` wins.
3. If no provider answers, it asks the parent: `resource → project → workspace`. A resource can therefore use a workspace-level adapter such as `markdown/recent`.
4. The result is cached on the handle until `registry.revision` changes, which happens on any add or removal.

Two related calls:
- `require(id)` works like `get`, but it throws `No adapter "<id>" on <uri>` when nothing answers.
- `list()` returns what the handle offers right now, as `{id, source, priority, view}`. It is meant for an "Open with…" menu, an agent, or debugging.

**Lookup is synchronous.** A provider whose work is slow or remote returns an object with async methods. So asking which adapter applies never waits on I/O; only using the adapter does.

## How one fragment uses another

Through a handle, inside the runtime's process. The markdown fragment stores no text. It asks the resource for whatever provides `files/content`:

```js
// app/markdown.js, the outline
const md = await resource.require("files/content").read();
```

The files fragment provides `files/content`. Its object reads and writes through the files fragment's own `f.call`:

```js
// app/files.js
create: (resource, f) => {
  const spec = storageOf(resource.project);           // {backend, root} from the project declaration
  return {
    read:  () => resource.memo("files/text", () => f.call("read", spec, `/${resource.path}`)),
    write: async (content) => { await f.call("write", spec, `/${resource.path}`, content);
                                resource.changed(); },
    …
  };
}
```

One read crosses three boundaries:

```
markdown adapter ──resource.require("files/content")──▶ files adapter        (same process)
                                                          │ f.call("read", spec, path)
                                                          ▼
                                            files fragment instance           (its own DO / cell)
                                                          │ ctx.files(spec)
                                                          ▼
                                            FilesApi backend: kv | node | opfs | local
```

The markdown fragment depends on the id `files/content` and nothing else. It doesn't know:
- that the files fragment exists;
- which storage backend the project uses;
- where that storage lives.

Another fragment could provide `files/content` instead, or override it with a higher priority, and markdown would not change.

A fragment reaches its own server the same way, through an adapter it contributed itself. The markdown editor calls `resource.workspace.require("markdown/recent").opened(uri)`. That reaches the workspace-level adapter, which calls `f.call("opened", uri)` on the markdown instance.

## Views: the provider is chosen by MIME type

A view is an adapter with a `view` name and an `open(params)` method. A view is addressed by URI (`resource+editor://notes/a.md`) or in code:

```js
await workspace.resolve("resource://notes/a.md").view("editor").open();
```

`ResourceView.open` asks `registry.view(resource, "editor")` for the best provider: the highest priority among those whose MIME type matches. It then calls `resource.require(provider.id).open(params)`. In the notes application:

| MIME | Winning `editor` provider | Fragment |
|---|---|---|
| `text/markdown` | `markdown/editor` | markdown |
| `application/pdf` | `pdf/viewer` | pdf |
| `image/*` | `image/viewer` | image |
| anything else | `files/text-editor`, priority -10 | files |

The explorer's `explorer/open` command is just this call. The explorer knows nothing about the markdown, PDF or image fragments: installing the PDF fragment is enough to make clicking a PDF open the PDF viewer.

## Commands: the entry point from outside

Commands live in the same registry, by id. The outside starts them in two ways:
- `runtime.run(id, args)`;
- `runtime.action(msg)`, with an A2UI action whose name is a command id and whose context is the arguments.

Arguments and replies are JSON. A command that draws UI replies with A2UI messages.

A command gets URIs, not file paths. It resolves them through the workspace and then works through adapters:

```js
// app/markdown.js, "markdown/save"
run: async ({ workspace }, { uri, text }) => {
  const resource = workspace.resolve(uri);
  await resource.require("files/content").write(text);     // the files fragment does the I/O
  return [data("editor", "/outline", await outline(resource)),
          data("editor", "/status", `Saved ${uri}`)];
}
```

A command can run another fragment's command by id, with `runtime.run("other/command", args)`. That is the second way fragments call each other, and the only one besides adapter lookup.

## Why it is this way

- **One table for adapters and commands.** A fragment's contribution is added and removed as one unit, through `source`. Nothing can stay half-installed.
- **String ids, not classes or tokens.** Class keys break across bundles and can't cross RPC. A string works in every host, and TypeScript can still give types through one map from id to interface.
- **Conditions as data (`level`, `mime`, `priority`), not predicates.** The registry can list, explain and choose providers without running fragment code. That is what makes `list()` and view selection possible.
- **Adapters run in the runtime; only `f.call` crosses into an instance.** Calls between fragments are plain method calls in one process: no RPC chain, no waking other fragments' instances. A fragment instance wakes only for its own data. Laziness needs no stand-ins: an adapter is a cheap object, and the instance is reached on the first `f.call`.
- **Commands take URIs.** A resource is the unit that adapters attach to, so a command that opened files directly would bypass every adapter. Storage is a detail of `files/content`: the project declares it (`{name, files: {backend, root}}`) and the files fragment reads it.

## What will surprise you

- **An adapter without `mime` matches every handle of its level.** That includes PDFs and images. Declare `mime` unless the adapter really applies everywhere.
- **Equal priorities resolve by registration order.** That order is the order of fragments in the application, then of overlay additions. Give a deliberate fallback a negative priority, as `files/text-editor` does, rather than relying on order.
- **A duplicate command id breaks the runtime, not just the install.**
  - Adapter ids may repeat (that is how overriding works); command ids may not. `addCommand` throws `Command "<id>" is taken`.
  - `install` saves the configuration before it contributes. So after the throw, the fragment stays in the configuration, and every later build of that runtime throws the same error.
  - The prototype doesn't guard against this. Check for clashes in the catalog.
- **`get` caches misses too.** An `undefined` stays cached until the registry changes. Installing the provider later fixes it, because any add bumps the revision.
- **`f.call` crosses a Durable Object boundary.** Arguments and results must be structured-cloneable: no functions, no class instances, no handles. Pass URIs and specs, not resources.
- **Memoized values live in the runtime's memory.** `resource.memo(key, …)` recomputes after `resource.changed()`. The memo and the adapter cache disappear when the runtime is evicted, and both rebuild on the next lookup. Write through an adapter that calls `changed()` (`files/content.write` does). A write that bypasses it leaves stale outlines and HTML until eviction.
- **A throwing `create` breaks the lookup.** It doesn't decline. To decline, return `undefined`.

## Reference

| Call | Where | What it does |
|---|---|---|
| `registry.add(provider)` → removal | `src/adapters.js` | adds an adapter provider; bumps `revision` |
| `registry.addCommand(command)` | `src/adapters.js` | adds a command; throws on a taken id |
| `registry.removeSource(source)` | `src/adapters.js` | removes a fragment's adapters and commands |
| `registry.match(handle, id?)` | `src/adapters.js` | providers that serve the handle, best first |
| `registry.view(resource, name)` | `src/adapters.js` | the best provider of a view |
| `handle.get(id)` / `require(id)` / `list()` | `src/adapters.js` | look up an adapter, walking up to the parent |
| `contribute(registry, fragment, link, scope)` | `src/fragment.js` | registers a fragment, binding its `f` |
| `f.call(method, …args)` / `f.setting(handle, key)` | `src/fragment.js` | the fragment's own instance; its settings |
| `workspace.resolve(uri)` | `src/workspace.js` | a workspace, project, resource or `ResourceView` |
| `resource.view(name, params).open()` | `src/workspace.js` | opens the best view for the resource |
| `resource.memo(key, compute)` / `changed()` | `src/workspace.js` | derived values, recomputed after a change |
| `runtime.run(id, args)` / `action(msg)` / `commands()` | `src/runtime.js` | runs and lists commands |
