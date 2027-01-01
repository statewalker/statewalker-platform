# Architecture: typed contracts between fragments

> Written for apps/platform-model, the prototype that became the platform's code base; its applications have a folder each since statewalker-platform#338 (see [modules.md](modules.md)).

A fragment (a plugin) adds to a workspace in two ways:
- **Adapters:** capabilities attached to a workspace, a project or a resource.
- **Commands:** named actions the outside (the page, an agent) can run.

All fragments put both into **one table, the `Registry`**. A fragment never imports another
fragment's code and never calls another fragment's instance. Instead it:
1. imports the other fragment's **contract**, its `api.ts`: tokens and types, no implementation;
2. asks a *handle* (a workspace, project or resource) for an adapter by token;
3. lets the registry decide which fragment answers.

The only thing a fragment calls directly is its own server half.

This document describes the prototype, which was `apps/platform-model` on statewalker-platform's `main` (it began on branch `prototype/platform-model`) and is now the platform's packages and fragments, its applications in `apps/` (statewalker-platform#338).

## The shape

```
                         app runtime (one per user and application)
┌──────────────────────────────────────────────────────────────────────────────┐
│  Registry  ── providers: {id, level, mime, priority, view, source, create}   │
│            ── commands:  {id, source, title, run}                            │
│                                                                              │
│  workspace://w ───────── Adaptable, level "workspace"                        │
│    └ mount://notes ───── Adaptable, level "mount",    options {files: …}     │
│        └ resource://notes/a.md ─ Adaptable, level "resource", mime by ext    │
│                                                                              │
│  contribute(fragment) for each fragment, then checkRequires(...)             │
└──────────────┬───────────────────────────────────┬───────────────────────────┘
               │ f.server.rpc(…)  (files only)     │ f.server.opened(…)  (markdown only)
               ▼                                   ▼
   files fragment instance               markdown fragment instance
   (own DO, own SQLite: kv + files)      (own DO, own kv)
```

- **The app runtime** holds the registry, the workspace tree, and the adapter objects that
  fragments create. All adapter and command code runs here, in one process.
- **A fragment instance** is one Durable Object per pair of app runtime and fragment, hosting the
  fragment's `server` methods and its own storage. It wakes only when its own fragment calls it.

## Where code lives: by kind, one folder per fragment

```
../../packages/core.sdk/   the platform model, host-free: tokens, registry, handles, workspace, fragment format
../../packages/core.host/   the app runtime: the bodies of the three Durable Objects: runtime, fragment instance, profile
src/hosts/backends.ts              the storage backends every host enables (system.s3/backend)
../../packages/core.host.{node,workerd,browser}/   what differs per host: the in-process host, the Workers, files backends
src/hosts/      the app's entries: its catalog on each host
../../packages/core.sdk/ (./a2ui, ./client)   A2UI messages, the shared "editor" view, the client-half contract
../../fragments/system.files/src/code-editor.ts   CodeMirror for the editing fragments' client halves (system.files/code-editor)
../../packages/core.shell.browser/   the page: ./connection (transports, page storages), ./vault, and the React workbench
../../fragments/<f>/   one package per fragment (below), src/ and, for React, client/
apps/           application templates and the host's catalog
web/            the page's entry (startPage, the seed), its stylesheet, CellB in a Dedicated Worker
scripts/        build (Rolldown), the scenario, the host runner
test/           Vitest suites, plus compile-time type checks (token-types.ts)
```

A fragment's folder is split by kind of code:

| File | Holds | Who may import it |
|---|---|---|
| `api.ts` | the public contract: tokens, the types of the adapters and commands they name, shared props | anyone: other fragments, the page, apps |
| `index.ts` | `defineFragment({...})`: id, settings, `requires`, server, `contributes` | the catalog only |
| `server.ts` | the server half (`defineServer({...})`) and the `Link` type its contributions use | its own folder |
| `adapters.ts`, `views.ts`, `commands.ts` | the contributions, each a function of the fragment's `f` | its own folder |
| `client.ts` | the page half: catalog components (`activate(renderer)`) | built for the page |

## A token is a string id with a type

```ts
// ../../fragments/system.files/src/api.ts
export const ID = "system.files";
export interface FileContent { text(): Promise<string | undefined>; write(c: string | Uint8Array): Promise<void>; … }
export const FileContent = adapterToken<FileContent>(`${ID}/content`);
export const SaveFile = commandToken<{ uri: string; text: string }, A2uiMessage[]>(`${ID}/save`);
```

**Names** (statewalker-root ADR `fragment-and-key-naming`). A fragment's id is reverse-domain,
lowercase `[a-z0-9-]` parts each starting with a letter: `system.<name>` for core fragments
(files, explorer, workbench, l10n, s3), `org.statewalker.<name>` for ours (markdown, image, pdf,
portable-text), the publisher's own domain for anyone else's; `org.example.*` only in tests.
Applications are `org.statewalker.app.<name>`. Every key a fragment declares (commands,
adapters, views, menus, settings, vault keys, texts) is `<fragment id>/<local key>`, and
`contribute` refuses a command or view type under another fragment's id. Each `api.ts` exports
the id as `ID` and builds its keys from it, so no id is written by hand elsewhere; other
fragments import `ID as FILES`. The folder is `fragments/<id>`; `test/naming.test.ts` checks all
of this.

At run time a token is `{ kind, id }`. Its type parameter exists only for the compiler. The id
is the key everywhere: the registry, RPC, URIs, the JSON API. So a token survives separate
bundles, isolates and the wire. The type gives these checks:

| Where | Checked |
|---|---|
| `resource.require(FileContent)` | returns a `FileContent` |
| `provide(FileContent, { create })` | `create` must return a `FileContent` (or `undefined` to decline) |
| `provide(X, { view: Editor })` | the adapter's `open()` result must match the view's (`Editor` opens to A2UI messages) |
| `command(SaveFile, (scope, args) => …)` | `args` is `{ uri, text }`; the reply must be `A2uiMessage[]` |
| `button("save", "Save", SaveFile, context)` | the context has `uri` and `text`, each a literal or a binding |
| `f.server.read(spec, path)` | the server method's parameters and result, made async |
| `f.setting(handle, "theme")` | only the fragment's own setting keys |

`test/token-types.ts` holds a failing example of each: `tsc` fails if any of them compiles.

The type and the token share a name (`FileContent`), so one import brings both. A view
token (`viewToken<R>("editor")`) names a view and its result; `resource.view(Editor).open()`
returns `Promise<A2uiMessage[]>`.

## A fragment is one object

```ts
// ../../fragments/org.statewalker.markdown/src/index.ts
export default defineFragment({
  id: MARKDOWN,
  version: "1.0.0",
  settings,                         // { theme: "plain" }: defaults, read as "<id>/<key>"
  requires: [FileContent],          // tokens of other fragments (or the runtime) it uses
  server,                           // defineServer({ opened, recent }): runs in its instance
  contributes: (f) => [...adapters(f), ...views(f), ...commands()],
});
```

`contributes(f)` returns a list built with two functions, `provide(token, {...})` for adapters
and `command(token, run, title)` for commands. A provider is data plus one factory:

| Field | Meaning |
|---|---|
| `level` | `workspace`, `project` or `resource`; types the handle `create` receives |
| `mime` | a condition on the resource: `["text/markdown"]`, `["image/*"]`; without it, every handle of the level |
| `priority` | higher wins when several providers match; default 0 |
| `view` | a view token: the adapter is reachable as `resource+<view>://…` |
| `create(handle)` | the adapter object, or `undefined` to decline |

`f` is what the fragment gets from itself:
- `f.server` is a typed proxy of its own server half;
- `f.setting(handle, key)` reads its own settings through the scope chain.

## Registration: the runtime assembles, then commits

A fragment has no `init` and never touches the registry. On every wake, and before every change
of fragments (`create`, `install`, `remove`, `upgrade`, `importRuntime`), the app runtime
assembles a registry in four steps (`RuntimeCell.#assemble`):

1. It creates a `Registry` and a `Workspace`, and adds its own adapters (`Settings`, `Vault`).
2. It calls `contribute(registry, fragment, link, scope)` for each fragment. A fragment's command
   ids are checked before anything of it is added: a taken id throws
   `Fragment "<id>": command "<cmd>" is taken`.
3. It runs `checkRequires(registry, fragments)`: every token a fragment requires must be
   provided by a fragment or by the runtime. Otherwise it throws
   `Fragment "<id>" requires adapter "<token>", which nothing in this runtime provides`.
4. Only then does `#commit` save the configuration and swap in the new registry.

So a set of fragments that does not hold together is refused and never stored. This happens,
for example, when removing the files fragment while markdown requires `FileContent`.

Every entry carries `source: fragment.id`, so `registry.removeSource(id)` takes a fragment's
adapters and commands together. The fragment instance's data is kept after removal.

## Lookup: `handle.get(token)` walks up the tree

`Workspace`, `Project` and `Resource` all extend `Adaptable`. `get(token)` works in four steps:
1. `registry.match(handle, id)` keeps the providers with the handle's level, the id and a
   matching MIME type, highest priority first.
2. It calls `create(handle)` on each in turn. The first result that isn't `undefined` wins.
3. If none answers, it asks the parent: `resource → project → workspace`.
4. The answer is cached on the handle until `registry.revision` changes.

`require(token)` throws `No adapter "<id>" on <uri>` instead of returning `undefined`. `getById(id)`
is the untyped form, used for ids that arrive as strings (the JSON API). **Lookup is synchronous**:
anything slow or remote is an async method of the returned object.

## How one fragment uses another: files on the real FilesApi

The markdown fragment stores no text. It asks the resource for `FileContent`, a token it imports
from `../../fragments/system.files/src/api.ts`:

```ts
const md = (await resource.require(FileContent).text()) ?? "";
```

The files fragment provides two adapters, both on the webrun-files API:
- **`ProjectFiles`**, at project level: the project's storage as a real `FilesApi`, a
  `webrun-files-rpc` client;
- **`FileContent`**, at resource level: `text()`, `bytes()`, `write()`, … built with webrun-files'
  `tryReadText`, `writeText` and `tryReadFile` over that FilesApi.

`write()` also calls `resource.changed()`, so every view derived from the resource recomputes.

```
markdown adapter ──resource.require(FileContent)──▶ files adapter            (same process)
                                                      │ tryReadText(files, path)
                                                      ▼
                                        FilesApi = newFilesRpcClient({ rpc })   (same process)
                                                      │ exists, openRead, readChunk…, closeRead
                                                      │ each one f.server.rpc(spec, method, args)
                                                      ▼
                                        files fragment instance: newFilesRpcServer({ fs })
                                                      │ ctx.files(spec)
                                                      ▼
                         FilesApi backend: SqliteFilesApi (the instance's DO SQLite) |
                                           NodeFilesApi | BrowserFilesApi (OPFS, picked folder)
```

The markdown fragment depends on the `FileContent` contract and nothing else. It doesn't know:
- how the files fragment works;
- which backend the project uses;
- that the content crosses an RPC boundary.

Another fragment could provide `FileContent` at a higher priority, and markdown would not change.

A fragment reaches its own server the same way, through an adapter it contributes itself:
`RecentNotes` (workspace level) calls `f.server.opened(uri)` on the markdown instance.

## Views: the provider is chosen by MIME type

`resource.view(Editor).open()` asks `registry.view(resource, "editor")` for the best provider
(highest priority among those whose MIME type matches) and calls its `open(params)`:

| MIME | Winning `editor` provider | Fragment |
|---|---|---|
| `text/markdown` | `org.statewalker.markdown/editor` | markdown |
| `application/pdf` | `org.statewalker.pdf/viewer` | pdf |
| `image/*` | `org.statewalker.image/viewer` | image |
| `image/svg+xml` | `org.statewalker.svg/editor` | svg |
| anything else | `system.files/text-editor`, priority -10 | files |

The explorer's `OpenResource` command is this call, then `Views.open` on the ref it returns.
Installing the PDF fragment is enough for a click on a PDF to open the PDF viewer.

## Commands: the entry point from outside

The outside (the page, an agent) starts a command with `runtime.run(id, args)`. Over MCP a
command exposed to agents is a tool named from its key, `.` as `_` and `/` as `__`
(`system.files/new-file` is `system_files__new-file`), which every model API accepts;
`contribute` refuses an exposed command whose tool name would pass 64 characters. Arguments and
replies are JSON; a UI command publishes a view object and replies with its surface id. A
command gets URIs, resolves them through the workspace, and works through adapters:

```ts
command(SaveMarkdown, async ({ workspace }, { uri, text }) => {
  const resource = workspace.resource(uri);
  await resource.require(FileContent).write(text);
  return { outline: await outline(resource), status: `Saved ${uri}` };
});
```

A command can run another fragment's command by token: `scope.runtime.run(OtherCommand, args)`,
typed by that token. The page does the same over the JSON API: `run(ShowExplorer, {})` in
The page (`@statewalker/core.shell.browser`) checks the arguments against the token it imports from `../../fragments/system.explorer/src/api.ts`.

## Clients attach: their own Workspace, the same tokens

A page (or any client) attaches to its runtime: `attach` gives a snapshot (projects, the
registry's providers and commands as data, the client halves), and `attachWorkspace` in
`@statewalker/core.sdk` builds a `Workspace` from it. Its adapters come from the fragments'
client halves, `contributes(link)` beside `activate`, under the same tokens as the runtime's:
local, or over a runtime command (`proxyCommand`), and a resource's bytes over the content route.
The runtime pushes `resource-changed` over the client's events connection (`/ws/events/<name>`),
and the client's memos recompute:

```ts
// ../../fragments/org.statewalker.markdown/src/client.ts
export const contributes = (link: RuntimeLink) => [
  provide(Outline, { level: "resource", mime: ["text/markdown"],
    create: (r) => ({ headings: () => r.memo(`${ID}/outline`, () => proxyCommand(link, OutlineOf)({ uri: r.uri })) }) }),
];
```

The runtime stays the authority: a client half contributes adapters only, and reaches the
runtime only through its edge (NOTES.md §35).

## UI: view objects, served to every connection

A fragment's UI is a **view type**, contributed like an adapter: `viewType({ type, load,
components, fields, data, actions, watches })`. The runtime is the **view hub**:
`@statewalker/webrun-views`' declarative view types, driven by `packages/core.host/src/runtime-views.ts`:
- `workspace.require(Views).open(ref)` publishes an object, `{ id, type, params }`;
- every subscriber connection (a WebSocket to the runtime's Durable Object, a MessagePort in
  process) gets one A2UI surface per object, with the data model `{ ...data, ...fields }`;
- `fields` are what subscribers write (`setData` at `/<field>`, drafts); `data` names what only
  the app writes (the hub refuses subscribers). Both are webrun-views fields, because an object's
  values reach open surfaces only as field writes;
- a connection runs an action (an A2UI `action` on the surface). Then `load` runs again, and what
  it changed is written by the app, field by field, to every connection;
- `resource.changed()` reloads the objects whose type `watches` that URI.

The `editor` view opens to a ref (`editorRef(type, uri)`), and `OpenResource` publishes it:

```ts
provide(EditorView, { level: "resource", mime: ["text/markdown"], view: Editor,
  create: (resource) => ({ open: async () => editorRef("org.statewalker.markdown/editor", resource.uri) }) }),
viewType({ type: "org.statewalker.markdown/editor", fields: ["text"], data: ["uri", "title", "status", "outline"], watches: watchesOwn,
  async load(object, { workspace }) { object.fields.text = await …text(); object.data.outline = … },
  components: () => [...editorHead(bind("/title")), field("body", "Markdown", bind("/text"), "longText"), act("save", "Save", "save")],
  actions: { async save({ object, scope }) { await …write(object.fields.text) } } }),
```

The snapshot (kv `views`) holds refs and field values, so the open surfaces and their drafts
come back after a sleep. The page draws the surfaces with `@statewalker/webrun-views-react` (shadcn/ui), with the
page's own components registered over it (`core.shell.browser/src/components.tsx`), in DockView panels (NOTES.md §13, §34).

## Menus, dialogs and settings: contributions and an adapter, not page code

The workbench chrome follows the same rules, so a fragment adds to it without touching the page:
- **a menu item is a contribution**, `menu(Rename, { menu: "edit", title: "Rename…", key: "F2" })`
  (a command token, so the item cannot name a command that does not exist). The menu bar, the
  explorer's toolbar (`system.explorer/title`) and its context menu (`system.explorer/context`, filtered by
  `when`) are the items of those menus;
- **a dialog is an adapter call**, `await workspace.require(Workbench).ask({ title, inputs,
  choices })`. It shows on every connection, and any connection answers it. The command waits for
  the answer, so every value a command would ask for is also an argument (`name`, `confirm`,
  `onClash`), and a caller with no page never has to answer;
- **a notification** is `workbench.notify(level, message)`, on every connection; `{ user }` sends it
  to one member's pages alone, and a function for `message` gives each member their own text (or
  none), what they may see (statewalker-platform#415). A command run from a menu that fails
  becomes an error notification;
- **a setting is a contribution in a group**, `setting({ key: "showHidden", group:
  "files.explorer", title, type })`, its default in the fragment's `settings` (a key without one
  is refused). Groups are dotted ids, "files" the parent of "files.explorer"; any fragment may
  declare one with `settingsGroup({ id, title, order })` and add settings to another's. The
  settings dialog shows the tree, a search, and each setting's value in the User scope (the
  profile) and the Workspace one, where the value came from, and a reset.

```ts
command(Delete, async ({ workspace }, { uri, confirm }) => {
  const targets = await workspace.require(State).targets(uri);        // or the selection
  if ((confirm ?? (await settings.get(CONFIRM_DELETE))) !== false) {
    const { choice } = await workspace.require(Workbench).ask({ title: "Delete?", choices: [...] });
    if (choice !== "delete") return { cancelled: true };
  }
  ...
}),
menu(Delete, { menu: "system.explorer/context", title: "Delete", when: ["file", "directory"], key: "Delete" }),
```

## Languages: the runtime writes in the user's language

Every text a person reads is written by the runtime (menus, dialogs, notifications, views' data),
so the runtime translates, in the language the setting `system.l10n/locale` gives. That
setting, like the theme, is set in the User scope (the profile), so it follows the user to each
of their runtimes. A change reloads every view, and every connection shows the new language.
- **a fragment's languages are its sidecar**: the fragment `<id>.l10n`, a folder with a
  `<locale>.json` each (`defineSidecar({ of: EXPLORER, locales: { de, fr, ru } })`), one per
  fragment (statewalker-root#851), shipped in the fragment's package as its `./l10n` entry,
  `src/l10n/` (statewalker-root#951); one language may also ship alone as a package
  `<id>.l10n-<locale>` (`defineSidecar({ of: EXPLORER, locale: "fr", messages })`). A runtime that has the
  main fragment loads its sidecars without naming them; excluding one drops that language. A
  sidecar declares no keys: its texts count as the main fragment's own, a single-locale
  sidecar's winning over a multi-locale one's, both over the fragment's own texts; two sidecars
  of one kind for one locale are refused. The English stays inline at each use, so a
  missing text falls back to it;
- **a fragment's assets are files** in its `assets/` folder (icons, images), declared by name
  (`assets: ["new-file.svg"]`) and served beside the page as `fragments/<id>/assets/<file>`. A
  sidecar declaring a file of the same name (a multi-locale one's in `assets/<locale>/`) replaces it in its language:
  `L10n.asset(namespace, file)` gives the URL for the interface language, and a menu item's
  `icon: "asset:language.svg"` is resolved the same way (the View menu's language badge is "EN",
  then "FR" from `system.workbench.l10n`'s `assets/fr/` file);
- **a fragment may also carry texts itself**, `messages("en", { "items.one": "{count} item" })`,
  or translate another's: a language pack, `messages(locale, texts, namespace)`, fills only what
  the owner and its sidecars leave;
- **a fragment reads its texts** with `await workspace.require(L10n).translator(MY_ID)`:
  `t(key, english, params)`, numbers and dates formatted for the language, and plural forms by
  `Intl.PluralRules` (`items.few`);
- **the chrome derives keys** from contributions, in the contributor's namespace:
  `menus.<menu>.<command>`, `settings.<key>.title`, `settingsGroups.<id>.title`. A menu item or a
  setting keeps its English title and needs no code to be translated;
- **the page's own texts** are `page.*` keys of the workbench's bundles. The workbench object
  sends them with the locale and the theme, so the page holds no language of its own.

```ts
const t = await workspace.require(L10n).translator(EXPLORER);
await workspace.require(Workbench).ask({
  title: t("delete.title", "Delete {name}?", { name }),
  choices: [{ id: "delete", label: t("delete.ok", "Delete"), variant: "destructive" }, ...],
});
```

## Exports and imports between fragments

- **A fragment exports exactly one module: `api.ts`.** It holds:
  - tokens (adapter, command and view);
  - the interfaces those tokens name;
  - what the fragment's halves share (the name `PDF_VIEWER`).

  It imports only the platform's tokens and A2UI types, other fragments' `api.ts`, and package
  types. Importing it pulls no implementation: `../../fragments/org.statewalker.pdf/client/client.tsx` imports
  `PDF_VIEWER` for the page bundle and gets one name.
- **A fragment imports another fragment's `api.ts` only.** `test/architecture.test.ts` checks
  this rule and the previous one on every file under `fragments/`, `web/` and `apps/`. The one
  exception is `apps/catalog.ts`, which imports every fragment's `index.ts` to bundle it.
  In the page, a client half may share another's components through an export made for it, as
  `@statewalker/fragment.office/frame` is for `org.statewalker.pdf`'s viewer.
- **A fragment declares what it uses**: `requires: [FileContent, ProjectFiles]`. The imports give
  the compiler the types. `requires` gives the runtime the dependency, which it checks when it
  assembles (above). Adapters stay late-bound: requiring `FileContent` names the contract, not the
  files fragment, and any provider satisfies it.
- **As packages**, the same split is one `exports` entry: `@statewalker/fragment-files` exports
  `"./api"` (types and tokens) beside its default entry (the fragment). A consumer depends on the
  package for its API, while the application template decides which fragments are bundled.

## Why it is this way

- **Typed tokens instead of a declaration-merged map** (`interface Adapters { "system.files/content": … }`):
  - a token is imported, so each dependency between fragments shows as an import that a test can
    check;
  - a merged map is global, so any file sees every fragment's ids, whether its fragment depends
    on them or not;
  - tokens cost one small object per id.
- **String ids under the tokens.** Class keys break across bundles and can't cross RPC. A string
  works in every host, and the JSON API keeps using plain ids.
- **Conditions as data (`level`, `mime`, `priority`), not predicates.** The registry can list,
  explain and choose providers without running fragment code (`list()`, view selection).
- **Adapters run in the runtime; only `f.server` crosses into an instance.** Calls between
  fragments are plain method calls in one process; a fragment instance wakes only for its own
  data. The files fragment is the one fragment whose adapters reach their instance on every
  first read.
- **The real FilesApi across the boundary, not a bespoke one.** With `webrun-files-rpc`:
  - everything written for `FilesApi` works on a project's storage unchanged (webrun-files'
    utilities, sync, builders);
  - files of any size stream in chunks, and chunks that arrive twice or out of order are safe;
  - the bespoke API it replaces read whole files as base64 strings.
- **Assemble, then commit.** A configuration is stored only after its registry assembled, so a
  bad install cannot leave a runtime that fails on every wake.

## What will surprise you

- **A first read costs seven calls to the files instance; a write costs three.** The read is
  `exists`, `openRead`, four `readChunk` calls and `closeRead`. The four `readChunk` calls are the
  client's default read-ahead of 4, in flight at once. In a Durable Object deployment each one is
  a DO RPC. Memoized reads cost nothing; `readAhead: 1` makes a read four calls.
- **An adapter without `mime` matches every handle of its level**, PDFs and images included.
- **Equal priorities resolve by registration order**: the order of the application's fragments,
  then overlay additions. Give a fallback a negative priority, as `system.files/text-editor` does.
- **Adapter ids may repeat** (that is how overriding works); command ids may not.
- **`get` caches misses too.** An `undefined` stays cached until the registry changes.
- **`f.server` arguments and results must be structured-cloneable.** `Uint8Array` chunks are fine
  on workerd, CellB and the in-process host. Functions, class instances and handles are not.
- **Memoized values live in the runtime's memory.** A write that bypasses `FileContent.write`
  (another runtime, a program on a mounted folder) leaves stale views until the runtime sleeps.
- **A throwing `create` breaks the lookup**; to decline, return `undefined`.
- **A view object's data is recomputed by its type's `load` after every action**, so an action
  that wants to leave a message keeps it in a key `load` does not set (`status ??= ""`).
- **The JSON API carries no bytes.** A client half reads and uploads a resource's bytes through
  the runtime's content route (`GET`/`PUT /api/runtime/content`, the `runtime/content` adapter),
  and JSON callers pass base64 to `system.files/read` and `system.files/write`.

## Reference

| Call | Where | What it does |
|---|---|---|
| `adapterToken<T>(id)`, `commandToken<A, R>(id)`, `viewToken<R>(id)` | `packages/core.sdk/src/tokens.ts` | typed ids |
| `defineFragment`, `defineServer`, `provide`, `command` | `packages/core.sdk/src/fragment.ts` | the fragment format |
| `contribute(registry, fragment, link, scope)`, `checkRequires(registry, fragments)` | `packages/core.sdk/src/fragment.ts` | registration, then the dependency check |
| `registry.add` / `addCommand` / `removeSource` / `match` / `view` / `has` | `packages/core.sdk/src/registry.ts` | the table |
| `handle.get(token)` / `require(token)` / `getById(id)` / `list()` | `packages/core.sdk/src/adaptable.ts` | lookup, walking up to the parent |
| `workspace.resolve(uri)` / `resource(uri)`, `resource.view(token, params).open()` | `packages/core.sdk/src/workspace.ts` | URIs and views |
| `resource.memo(key, compute)` / `changed()` | `packages/core.sdk/src/workspace.ts` | derived values, recomputed after a change |
| `Settings`, `Vault`, `RuntimeApi` | `packages/core.sdk/src/runtime-api.ts` | what every runtime provides |
| `registerFilesBackend(name, open)`, `FilesSpec` | `packages/core.sdk/src/files/backends.ts` | FilesApi backends per host |
| `runtime.run(id, args)` / `commands()` / `readContent(uri)` / `serve(port)` | `packages/core.host/src/runtime-cell.ts` | the client surface (the edge: `packages/core.host/src/edge/edge.ts`, the methods by caller: `packages/core.host/src/rpc.ts`), reached from outside through `entry(token, …)` and `admit(token, …)`, which run the authorizer (`@statewalker/core.sdk/access`); `serve` serves the view hub to one connection. `call(uri, id, method, args)` and `open` are debug only |
| `viewType({...})`, `Views` (`open`, `reload`, `close`, `list`) | `packages/core.sdk/src/fragment.ts`, `packages/core.sdk/src/runtime-api.ts` | view types and the hub, for fragments |
| `ViewHub`, `serve(hub, port)`, `ViewClient` | `packages/core.host/src/` | the hub, one connection, a subscriber without a screen |
