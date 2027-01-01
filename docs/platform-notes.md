# Notes: what this prototype consolidates, and what it found

> A dated log, kept as it was written, of apps/platform-model, the prototype that became the platform's code base: its paths (`src/model/`, `src/cells/`, `src/views/`, `web/…`, `scripts/…`, `test/…`) are the prototype's before the split into packages (statewalker/statewalker-root#759) and into one folder per application (statewalker-platform#338). Today's modules are in [modules.md](modules.md) and the repository README's map; [platform-architecture.md](platform-architecture.md) and the applications' READMEs (apps/notes, apps/files, …) describe them.

2026-12-12, ported to TypeScript on 2026-12-13 (§9, §10); UI as view objects over A2UI
connections and the files explorer, 2026-12-13 (§11, §12); the same on shared-views and
shared-views-react themselves, with shadcn/ui, Tailwind and DockView, 2026-12-13 (§13); apps/files
ported, with menus, dialogs, notifications, settings and S3, 2026-12-13 (§14). Every result below was run on four
hosts, from the same files: Node in process, workerd 1.20261210.1, CellB 0.26.0 on Node 24.21,
and CellB in a headless Chromium tab (`node scripts/run.ts …`, all steps pass).
Sources are cited as `<repository> <path>`; "platform" is statewalker-platform at `af4ca4a`
(main, 2026-12-12), "root" is statewalker-root.

## Size

| Today (TypeScript, tests excluded) | Lines | Here (TypeScript, with comments) | Lines |
|---|---|---|---|
| platform `packages/workspace.core/src` | 2876 | `src/model/{tokens,registry,adaptable,workspace}.ts` | 430 |
| platform `packages/kernel-legacy.core/src` (app runtime, worker, runtime configuration, settings: 1683 of it) | 5208 | `src/model/{fragment,runtime-api,catalog}.ts`, `src/cells/{runtime-cell,fragment-cell,env}.ts`, `src/hosts/worker.ts` | 714 |
| platform `fragments/system.profile/src` + `fragments/system.settings/src` | 2882 | `src/cells/profile-cell.ts` + `src/vault/vault-client.ts` | 148 |
| platform `packages/files.core/src` | 1329 | `fragments/system.files/*.ts` + `src/storage/files-backends.ts` | 279 |

Not like for like: the real code has versions, validation, migrations, archives, consent,
passkeys and views that this prototype drops (each listed below). The comparison shows where the
weight is, not a target.

## 1. One adapter model (`src/model/{registry,adaptable,tokens}.ts`)

**Replaces five mechanisms:**
- platform `packages/workspace.core/src/public/types/adaptable.ts`, `adapters-registry.ts`:
  class keys, three levels, `adapterId` stand-ins (#734), revision-based invalidation;
- statewalker-shared `packages/shared-adapters/src/new-adapter.ts`: string keys on a plain
  `ctx`, parent walk;
- platform branch `prototype/do-active-runtime`, `src/porcelain.js`: string tokens, `when`;
- root `subjects/platform/research/porcelain-walkthrough.md`: async typed tokens, priority;
- root `subjects/platform/research/porcelain-runtime-consolidation.md`: "shared-adapters 2".

**The model:**
- **Key = a plain string**, `"<owner>/<name>"` (`files/content`, `runtime/settings`). It survives
  separately built bundles and RPC, and can be stored as data. TypeScript gets the type from a
  **token** that carries the string: `adapterToken<FileContent>("files/content")` (§9).
- **Provider = data + one function:** `{ id, level, source, priority, mime, view, create(handle) }`.
  The condition is declared (`mime: ["image/*"]`), so it can be listed, stored and shown.
  `create` may return `undefined` to decline.
- **Lookup is synchronous**, best priority first, then the parent handle (resource → project →
  workspace). Cached per handle until the registry's revision changes (from workspace.core).
- **Remote or slow work is the adapter's business**: its methods are async. That is what makes
  sync lookup and lazy fragments compatible: an adapter is a plain object; the fragment instance
  is reached only when a method calls `f.server.<method>(…)`.
- `list()` answers "what does this handle offer" (Open with…, agents) from the same data.

**Dropped:** class keys and self-construction (`new Token(handle)`); handle-local `setAdapter`;
adapter `close()`; `newAdapter`'s mutation of the context object. The settings scopes
(workspace.core had none, the consolidation note wanted the parent walk for them) come out of
the parent walk plus one project-level provider.

## 2. Workspace / Project / Resource and views (`src/model/workspace.ts`)

**Sources:** platform `packages/workspace.core/src/public/types/{workspace,project,resource}.ts`;
URI forms from root#703 Q8 and Q12; version-keyed caches from root#702; views as "an address
for one adapter" from `porcelain-runtime-consolidation.md` §1; the views asked for in root#705.

**Changed against workspace.core:**
- The workspace holds **no `FilesApi`**. Files are adapters (`FileContent`, `ProjectFiles`)
  contributed by the files fragment, like any other representation. The handles know nothing
  about storage, Durable Objects or Workers.
- **URIs:** `workspace://alice/notes`, `project://notes`, `resource://notes/readme.md`,
  `resource+thumb://notes/photo.png?w=256`. `resolve(uri)` returns the handle or the view.
- **A view is not a level**: `ResourceView.open()` finds the best provider declaring that view
  (a view token, `viewToken<R>("editor")`) for the resource and calls its `open(params)`.
- **Invalidation:** `resource.changed()` bumps a version; `resource.memo(key, fn)` recomputes when
  the version moved. The files adapter calls `changed()` after a write, so `markdown/html`,
  `markdown/outline` and `image/meta` recompute without knowing about each other (scenario step 2).
- Projects are declared names in the runtime configuration (root#703 Q7, without the `.project/`
  record or natures yet).

**Dropped for now:** natures, `ProjectBuilder`, `ProjectWatcher`, the VCS adapters
(the deleted 0.9 `workspace.core` builders and `workspace-vcs.core`, statewalker-root#760; on npm).
They fit as project-level providers with a `nature` condition next to `mime`; not tested here.

## 3. Fragments and the app runtime (`src/model/fragment.ts`, `src/cells/`, `src/hosts/worker.ts`)

**Sources:** platform `packages/kernel-legacy.core/src/app-runtime-object.ts` (`AppRuntime`,
`FragmentContext`, stand-ins), `worker.ts` (`serveFragment`, envelopes, instance names
`<runtime>/<fragment>`), `runtime-configuration.ts` (application ref + overlay + resolved);
ADRs `2026-11-17-fragments-with-wrangler-server-halves`, `2026-11-18-fragment-manifest-and-extension-points`;
root `research/do-active-runtime-prototypes.md` (lazy proxies, adapters run in the runtime);
platform.md's `AppFragment` class.

**A fragment is one plain object** (`fragments/org.statewalker.markdown/index.ts`):
`{ id, version, settings, requires, server, contributes: (f) => [provide(token, …), command(token, …)] }`,
its parts in one folder (§9).
- `server` runs in the fragment instance, one Durable Object per (app runtime, fragment), over its
  own storage. The contributions run in the app runtime's process.
- `f.server.<method>(…args)` is the only way from an adapter to its instance (cloneable values),
  typed by the server's methods. `f.setting(handle, key)` reads `<fragment-id>/<key>` through the
  scope chain.
- **Cross-fragment work stays in the runtime process**: `markdown/html` reads `files/content`
  in process; the markdown instance is never involved (scenario step 9: after a wake, an html
  view called only the files instance). This confirms do-active-runtime's finding and makes it
  the rule.
- A fragment may have no server half (`fragments/org.statewalker.image/`).
- **No `AppFragment` class is needed**: inheritance gave nothing that the plain object lacks.
  `defineFragment` is the identity, kept as a hook for types.

**An application is plain data** (`apps/notes.ts`): `{ id, version, fragments: [...], branding,
settings }`. The app runtime stores `{ id, owner, application: { id, version }, overlay: { add,
exclude }, projects }`, the same shape as kernel-legacy.core's runtime configuration minus `resolved`.
`install` and `remove` edit the overlay; data is kept (ADR fragment-lifecycle).

**Assemble, then commit.** `create`, `install` and `remove` build the new registry first:
- every fragment's contributions are registered, and a taken command id refuses the change;
- `checkRequires` refuses a set in which a fragment's `requires` has no provider.

Only then is the configuration saved. Before the port, `install` saved first, so a fragment
with a taken command id stayed configured and every later wake of that runtime failed
(`test/runtime.test.ts` covers both refusals).

**Simplified, on purpose:**
- **No contribution snapshots, no stand-ins.** Fragment code is bundled with the Worker, so a wake
  re-runs `contribute()` (microseconds) and only touches instances on use. Snapshots
  (kernel-legacy.core) matter only when fragment code is loaded from elsewhere (separate Workers, Worker
  Loader); then the same provider data (`id, level, mime, view`) is the snapshot: it is already
  data here.
- **One Worker, one generic `FragmentDO`** for every fragment. do-active-runtime already ran the
  per-fragment-Worker placement (service bindings) on both hosts; it changes how `f.call` is
  routed, not the model.
- **One RPC method per Durable Object**, `call(method, args)`, and one client surface on the runtime:
  `call(uri, adapterId, method, args)`, `open(viewUri)`, `adapters(uri)`, `setting`,
  `setSetting`, `install`, `remove`, `describe`. Commands (root ADR commands-exposures-and-agents)
  would be the same surface named; the prototype does not need a second one.
- No versions resolution, consent, archives, identity envelope. (Features, "required by",
  application upgrades, removal and export / import came later: §36.)

## 4. Profile, settings and the vault (`src/cells/profile-cell.ts`, `src/vault/vault-client.ts`)

**Sources:** platform `fragments/system.profile/src/{index,secrets,key-store}.ts` (device-local
profile and vault), `fragments/system.settings`, workspace.core `Settings`/`Secrets` (clear-text
JSON), kernel-legacy.core `AppRuntimeHost.profile.getSetting`, `runtime-settings.ts`; root#703 Q15;
platform#103/#111 (encrypted delivery to server halves).

- **The profile is one Durable Object per user**, shared by all of that user's app runtimes
  (step 4: Alice's profile setting reaches `alice/notes` and `alice/research`, not Bob).
- **Settings precedence, one chain:** fragment default < application < profile < workspace (app
  runtime) < project. It is two providers of `runtime/settings` (workspace and project level);
  `resolve(key)` returns `{ value, from }`.
- **The vault is opaque to every server object**: the profile stores a header (salt, wrapped data
  key) and sealed values; the runtime exposes `runtime/vault` with `keys()` and `sealed(key)`; the
  client unlocks with its password and unseals (step 7). Eviction cannot leak or lose a key, since
  no server object holds one. Same crypto as system.profile (AES-GCM data key wrapped by a PBKDF2
  key); passkeys and the remembered device key are other ways to unwrap, not tested.

## 5. Storage (`src/storage/kv.ts`)

One synchronous JSON key-value port over the Durable Object's SQLite (`ctx.storage.sql`, the API
workerd and CellB share). It replaces kernel-legacy.core `RuntimeStorage`, workspace.core's
json-per-key store and system.profile's Web Storage wrapper for this model.

Every cell now gets the Durable Object's storage itself (`DoSqlStorage`: `sql` and
`transaction`), not a kv. The kv is one table in it; the files fragment's `sqlite` backend puts
its tables beside it (§10). The in-process host gives each object a stand-in storage
(`@statewalker/db-sqlite-do/fake`, node:sqlite with DO's limits), so the same SQL runs on all
four hosts and the Map-based kv is gone.

## 6. Storages: FilesApi backends registered by the host (`src/storage/files-backends.ts`, `src/hosts/`)

A project is a declaration, `{ name, files?: { backend, root | handle } }`. The workspace does not
read `files`: only the files fragment does. Its instance opens the FilesApi from the host's backend
registry, and its adapters (`ProjectFiles`, `FileContent`) are the only way to reach content. A
command resolves a URI and asks the resource. Since §10, what it gets is the real `FilesApi`.

| Backend | Host | FilesApi | Run by |
|---|---|---|---|
| `sqlite` | every host | `@statewalker/webrun-files-sqlite` `SqliteFilesApi` over the instance's DO SQLite (`@statewalker/db-sqlite-do`) | all four runs |
| `node` | CellB on Node, the in-process host | `@statewalker/webrun-files-node` `NodeFilesApi` | `node`, `cellb`, `npm test` |
| `opfs` | CellB in a browser | `@statewalker/webrun-files-browser` over an OPFS directory | `browser` |
| `local` | CellB in a browser | the same, over a folder handle the page picked and stored in IndexedDB | `browser` |

- **Registering is host code, not fragment code.** Each host has an entry module:
  - `src/hosts/entry-node.ts` (wrangler `main`, CellB on Node, `nodejs_compat`);
  - `src/hosts/entry-browser.ts` (bundled by cellb's `bundleWorkerForBrowser`);
  - `src/hosts/worker.ts` (workerd, `sqlite` only).

  Each one imports the backends it can run before the Worker. A runtime lists what its host offers
  with `describe().backends`, and the explorer offers to mount on those.
- **On CellB, a Durable Object reaches a real folder.** On Node, `node:fs` works inside the object
  with `nodejs_compat`. In a browser, the Worker's code runs in the CellB worker's realm, so OPFS
  and IndexedDB are the page's origin's.
- **A picked folder crosses from the page to the worker as a handle in IndexedDB.** A worker
  cannot ask for permission, so the page asks when the user picks the folder. After a reload, the
  backend fails with `Permission for folder "…" not granted` until the page re-grants it (the
  "Grant folder access again" button). Headless runs can't show the picker, so the browser run
  stores an OPFS directory handle under the same key. The backend code is the same, only the
  picker is skipped.
- Sources:
  - files.core's mount table and `files/mount-types` point (`packages/files.core/src/`);
  - apps/files `fragments/system.files/client/files.ts` (a storage per mount) and `fragments/s3`.

  Dropped: the mount-table UI, several storages per project, the S3 mount type, and watching.

## 7. Commands and UI as A2UI from the runtime (`src/a2ui/`, `fragments/system.explorer/`, `web/`)

- **A command is a contribution**, `command(OpenResource, run, title)`, registered in the same
  `Registry` as adapters, so removing a fragment takes both. It runs in the app runtime with
  `{ workspace, runtime }` and returns JSON: A2UI messages for UI commands.
- **Commands open resources, not files.** `OpenResource { uri }` is
  `workspace.resource(uri).view(Editor).open()`. An **editor is a view**, `resource+editor://…`,
  chosen by MIME type and priority like any adapter:
  - markdown → `markdown/editor` (a text field, Save, the outline);
  - `image/*` → `image/viewer`;
  - anything else → `files/text-editor` at priority −10.

  apps/files' `editors` extension point becomes this view, and needs no point of its own.
- **The UI is sent, not shipped.** The page holds no application code. It draws the A2UI
  surfaces the runtime's view hub sends over its connection, and sends input back as writes and
  actions (§11). Until §11, a command's reply was A2UI messages for the page that asked; now
  commands publish view objects and reply with plain JSON (`{ surfaceId }`).
  - Bound values travel in the context: Save's `{ text: { "@path": "/text" } }` carries what the
    user typed.
  - The explorer's list is an A2UI `List` template over the data model, with relative bindings
    per item.
- **The explorer is a fragment of its own** (`system.explorer`), with no data and no files.
  It lists through `ProjectFiles`, opens through views and mounts through `runtime.addProject`.
  Since §12 it has the tree, selection, rename, move, copy, delete, upload and properties.
- **The renderer is under 200 lines of plain DOM** (`web/a2ui-renderer.ts`), for the basic components the
  fragments send. The platform's `fragments/system.a2ui` does what it leaves out: strict
  validation on `@a2ui/web_core`, catalog extensions by `defineComponent`, a policy for agents'
  surfaces, and no remount on update. On the wire the messages are the same, so a fragment's
  surfaces do not depend on which renderer draws them.
- **One page, four hosts.** `?host=server` posts to `/api` on the server that served the page
  (`scripts/run.ts serve node|cellb`). `?host=browser` starts CellB in a Dedicated Worker
  (`web/cellb-host.ts`) and posts the same requests to it, so the whole platform runs in the tab.

## 8. A fragment with a client half: PDFs (`fragments/org.statewalker.pdf/`)

- **The PDF fragment has two halves.**
  - The runtime half contributes the `editor` view for `application/pdf`: a surface whose main
    component, `PdfViewer`, is not in the basic catalog.
  - The client half defines that component for the page.

  The fragment declares `client: { source, components }`. `scripts/build.ts` builds it to
  `build/fragments/<id>.js`, and the page imports every module `runtime.clientModules()` lists,
  before the first surface arrives. Each module's `activate(renderer)` calls
  `renderer.define(name, render)`. This is system.a2ui's `catalog` extension point, without
  `defineComponent`'s declared and validated props.
- **The client half reaches content as the page does: through the runtime, by URI.**
  `PdfViewer` reads the bytes through the page's content route and hands them to PDFium.
  The surface carries only the URI. Inside the platform the bytes now travel as `Uint8Array`
  chunks (§10); only the page's JSON API still needs base64. Giving the page a URL, or
  `webrun-files-http`, would remove that.
- **Both halves share their contract**: the component's name is in
  `fragments/org.statewalker.pdf/src/api.ts`, imported by `src/views.ts` (which sends the component)
  and `client/client.tsx` (which draws it).
- **EmbedPDF** (2.15.1, MIT) draws the pages: its React plugins are part of the client half's
  bundle, and PDFium's wasm is served from `build/vendor/embedpdf` instead of its CDN. Both are
  loaded with the first PDF, so pages without PDFs never load them. The controls are the
  platform's own, in the toolbox; a PDF is not annotated.
- **Without the fragment, a PDF still opens**, in `files/text-editor` (priority −10), as for any
  unknown type. Removing the fragment takes away the view, and the page stops loading the client
  half on its next start.
- Open: client halves are trusted page code, with no isolation from the page and its other
  fragments. The renderer redraws a surface on every update, which would remount the viewer. The
  PDF viewer object has no fields and reloads only on a write of its PDF, so it is not redrawn in
  practice; system.a2ui's renderer keeps component identity, and this one would need to (§11).

## 9. TypeScript: typed tokens and fragment contracts (`src/model/tokens.ts`, `fragments/*/api.ts`)

**The question:** how to type adapters and commands so a provider, a consumer and a command's
caller agree at compile time, while ids stay strings on the wire. And how one fragment exports
its contract to another.

- **A token is a string id with a phantom type.** It is created with one of three functions:
  - `adapterToken<T>(id)`;
  - `commandToken<A, R>(id)`;
  - `viewToken<R>(id)`.

  At run time it is `{ kind, id }`. The typed API takes tokens:
  - `require(token)` returns `T`;
  - `provide(token, { create })` must create a `T`;
  - a view provider must open to the view's `R`;
  - `command(token, run)` gets `A` and returns `R`;
  - `button(…, token, context)` checks the context against `A`, each value a literal or a binding;
  - `runtime.run(token, args)` is typed.

  `test/token-types.ts` keeps a failing example of each, and `tsc` fails if any compiles.
- **Typed server and settings.** `defineServer({...})` types the context of server methods, and
  `f.server` is a proxy with their parameters and async results. `f.setting(handle, key)` accepts
  only the fragment's own setting keys.
- **Why tokens, not a declaration-merged map** (`interface Adapters { "files/content": … }`, the
  answer §1 proposed):
  - a token is imported, so every dependency between fragments is an import a test can check;
  - a merged map is global, so any file sees every fragment's ids;
  - tokens cost one small object per id;
  - the string under them keeps everything that worked: RPC, the JSON API, ids as data.
- **One contract module per fragment, `api.ts`.**
  - It holds tokens, the interfaces they name, and types its halves share.
  - It imports nothing but platform tokens and types and other `api.ts` files.
  - Other fragments, the page (`web/app.ts` runs `ShowExplorer` by token) and the application
    template import only it.
  - `test/architecture.test.ts` enforces the rule. As packages it is one `exports` entry
    (`"./api"`).
- **`requires: [tokens]`** names what a fragment uses from others. The runtime checks it when it
  assembles a registry (§3), so removing the files fragment from a notes runtime is refused,
  naming markdown and `files/content`. It names contracts, not fragments: any provider satisfies
  it.
- **Code by kind:**
  - `src/model`, `src/cells`, `src/storage`, `src/hosts`, `src/a2ui`;
  - one folder per fragment, split into `api.ts`, `index.ts`, `server.ts`, `adapters.ts`,
    `views.ts`, `commands.ts` and `client.ts`.

  ARCHITECTURE.md has the map.
- **Tooling.**
  - Node 24 and Vitest run the `.ts` files as they are (type stripping; `erasableSyntaxOnly`
    keeps the code strippable).
  - `tsc --noEmit` (TypeScript 7) checks the types, and Biome lints.
  - Rolldown builds the workerd Worker, the page, the CellB worker host and the fragments' client
    halves.
  - CellB on Node loads `src/hosts/entry-node.ts` directly: it bundles `main` with esbuild.
  - The `cloudflare:workers` types are a 7-line declaration (`src/hosts/cloudflare-workers.d.ts`),
    not `@cloudflare/workers-types`, whose globals clash with the DOM's.

## 10. Files on the real webrun-files API (`fragments/system.files/`)

**Before:** the files fragment had a bespoke API:
- server methods `read`, `write`, `readBase64`, `list`, returning whole files as strings;
- a hand-written FilesApi over the instance's JSON kv, with content as base64.

**Now:**
- **The default storage is `SqliteFilesApi`** (`@statewalker/webrun-files-sqlite`) on the files
  instance's own Durable Object SQLite, through `@statewalker/db-sqlite-do`.
  - Each project gets its own tables (`tablePrefix: fs_<root>_`).
  - Content is in blocks under DO's 2 MB row limit, deflated where `CompressionStream` exists.
  - It ran unchanged on workerd, CellB on Node, CellB in a browser (sqlite-wasm in OPFS) and the
    in-process stand-in. `ctx.storage.transaction()` worked on all of them.
- **The runtime gets the project's storage as a real `FilesApi`**: `ProjectFiles.files` is a
  `@statewalker/webrun-files-rpc` client.
  - Its calls (`exists`, `openRead`, `readChunk`, `openWrite`, `writeChunk`, …) go through one
    server method of the files fragment, `rpc(spec, method, args)`.
  - That method answers them with `newFilesRpcServer({ fs })`, one per open FilesApi, in the
    instance's memory.
  - `Uint8Array` chunks crossed DO RPC on workerd and on CellB, and the in-process host's
    `structuredClone`.
- **`FileContent` is built from webrun-files utilities** (`tryReadText`, `writeText`,
  `tryReadFile`) over that FilesApi: `text()`, `bytes()`, `write(string | Uint8Array)`,
  `remove()`, `exists()`, and `base64()` for the page.
- **Measured cost, per operation:**

  | Operation | Calls to the files instance |
  |---|---|
  | first read of a small file | 7: `exists`, `openRead`, four `readChunk` (read-ahead 4), `closeRead`; with `readAhead: 1`, 4 |
  | write | 3: `openWrite`, `writeChunk`, `closeWrite` |
  | read of a missing file | 1: `exists` |
  | listing a project | 1 per page of 256 |
  | memoized read | 0 |

  The bespoke API needed one call for each of these, by holding whole files. On a Durable Object
  deployment every call is a DO RPC: fine for streams and large files, chatty for a notes app.
  The four read-ahead calls go out at once, so a first read waits for four round trips in a row, not seven.

## 11. UI as view objects over A2UI connections (`src/views/`, `fragments/*/views.ts`)

> Since §13 the hub, the server stub and the client stub are shared-views' own (copied whole);
> this section's cut-down copy is gone. The decisions below stand.

**The question:** instead of commands answering A2UI to the page that asked, can the runtime
publish view objects, serve each one as a surface to every subscriber connection (another tab,
an agent), and take input back as writes and actions? Designed in root ADRs
`ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`, applied to the files app in root
`subjects/platform/research/ui-models-subscribers-a2ui.md` (#611).

**Sources, copied and cut down** (each file names its source): statewalker-shared
`packages/shared-views/src/` at `9dc9573`:
- `objects/view-object.ts`, `objects/view-type.ts`, `hub/view-hub.ts` → `src/views/view-hub.ts`;
- `wire/serve.ts` → `src/views/serve.ts`;
- `wire/client-stub.ts` → `src/views/client.ts` (the scenario's "tab" and "agent");
- `a2ui/profile.ts`, `wire/port.ts` → `src/views/wire.ts`.

They are 2796 lines there and 552 here (with comments). **Dropped:** write policies (every field is a draft, the
last writer wins), versions, `base` and the stale check, the change log and duplicate re-sends,
schemas and submit checks, the access policy and read-only marks, the client's pending layer,
`/meta/actions` statuses (the outcome goes to the runner as `agentFunctionResponse` only).

**The model:**
- **A view object is data**: `{ id, type, params, data, fields, version }`. Its surface's data
  model is `{ ...data, ...fields }`, so a field `text` is bound at `/text`.
- **A view type is a contribution**, `viewType({ type, load, components, fields, actions,
  watches })`, registered in the same `Registry` as adapters and commands, so removing a fragment
  takes its view types too, and the hub drops their objects (`prune`).
  - `load(object, scope)` computes `data` (and field defaults) from `params`. It runs on open, on
    restore, after each action of the object, and when a resource it `watches` changes.
  - So a type, not the object, holds the logic, and a snapshot needs only `{ id, type, params,
    fields }`. After a sleep, an editor comes back by reading its resource again, its unsaved draft
    on top (scenario step 13).
- **Fragments publish through the runtime's `Views` adapter** (`open(ref)`, `reload`, `close`,
  `list`). The `editor` view now opens to a **ref**, `{ id: "editor:<uri>", type, params: { uri }
  }`, and `OpenResource` publishes it: one editor per resource, shared by every connection
  (each page shows it in tabs of its own, and the last tab closed closes it).
  "Open with" opens another provider's ref under `editor:<uri>#<provider>`.
- **Input comes back two ways:**
  - a **write**, `callAgentFunction setData { path, value }`, sets one field. Every connection,
    the writer's included, gets `updateDataModel` at that path. A path that is not a declared
    field is refused (`not writable: title`).
  - an **action**, a standard A2UI `action` on the surface: the event name is the action's name and
    the context is its input. Actions run one at a time per object. Then `load` runs again and
    every connection gets the object's components and data model. `close` is every object's action.
- **Commands stay the API for agents and the JSON API.** They publish objects and reply with
  JSON: `ShowExplorer` → `{ surfaceId }`. An object's action may run a command (the explorer's
  `click` runs `OpenResource`).
- **A write from anywhere reloads what shows it.** `resource.changed()` reaches the hub
  (`workspace.onChange`), which reloads every object whose type `watches` the URI. A note written
  through the JSON API shows up in the open editor (scenario step 10).

**Decided fast, as the handoff allowed:**
- **The view hub is the app runtime** (`RuntimeCell`). It already holds the workspace, the
  registry and the fragments' code, so loads and actions are calls in one process. The hub's
  snapshot is one kv key (`views`), saved on every publish, removal and write.
- **The connection is a WebSocket to the runtime's Durable Object**, on every Worker host:
  `GET /ws/runtime/<name>` reaches `AppRuntimeDO.fetch`, which accepts a `WebSocketPair` and
  serves the hub over it.
  - It ran unchanged on workerd and on CellB on Node (`project.fetch` with `Upgrade`).
  - In the browser, the page's CellB worker opens the same socket and relays it to a MessagePort
    it hands the page (`web/cellb-host.ts`), so the page never sees a socket. A browser drops
    `Upgrade` from a Request; CellB reads it from an own `headers` property, as cellb's
    `withUpgrade` sets it.
  - The in-process host connects with a MessageChannel (`localHost.connect`).
  - The socket is a standard one (`accept()`), which keeps the object in memory while someone
    watches. Hibernatable sockets (`ctx.acceptWebSocket`) would let it sleep; CellB lists them as
    a later prototype, and they are not tried here.
- **The page keeps the plain-DOM renderer** rather than `@a2ui/web_core` (no new dependency).
  Two changes make frequent updates bearable:
  - an update equal to what the model holds is skipped, so the echo of the page's own typing
    draws nothing;
  - a redraw puts the focus and the caret back in the field that had them.

  Typing is sent 150 ms after the last key, and an action first flushes pending writes, so Save
  saves what was typed. Component identity across redraws is still missing (§8).

**What will surprise you:**
- **A server must close its sockets before it stops.** workerd waits for open WebSockets to
  drain, so a restart with a scenario client connected hangs. Open sockets (and MessagePorts)
  also keep a Node process alive. The runner closes its connections first.
- **Two tabs of one origin cannot both run the platform in the tab.** The in-tab CellB host is
  one worker per tab, and its OPFS pool is exclusive. So in the browser, the second subscriber is
  a second connection from the same page (step 14). Two pages work against `serve node|cellb`.
- **A reconnecting client names its surfaces in `hello`.** It gets those back resumed
  (`updateComponents` and the whole data model, no `createSurface`), and `deleteSurface` for the
  ones that are gone. The page reconnects by itself 1 s after its socket closes.
- **Everything shown is shared**: the explorer's selection, its open folders, its form, and the
  editor drafts are the same for every connection. A per-connection selection would be a view
  object per connection, or connection-scoped fields, which the ADRs do not decide yet.

## 12. A files explorer on the model (`fragments/system.explorer/`)

**One view object per workspace, `explorer`**, from the explorer fragment:
- **data:** each project's tree, flattened into rows (folders first, open folders expanded,
  dot files hidden, 500 rows at most); the properties of the selected entry; the storages to mount
  on.
- **fields:** `selected`, `expanded`, `name` (the form's one input), `mountName`, `mountRoot`.
- **actions:**
  - `click {uri, kind}`: a folder opens or closes, a file is selected and opened;
  - `openWith {provider}`;
  - `newFile` and `newFolder`, in the selected folder or the selected file's;
  - `rename`, `move` (to a folder), `copy` (to a path);
  - `delete`, `refresh`, `mount {backend}`.

It works through the contracts only:
- `ProjectFiles.files`, the real FilesApi: `list`, `stats`, `mkdir`, `move`, `copy`, `remove`;
- the `editor` view and its providers, for "Opens in" and "Open with";
- `resource.list()`, for what a resource offers;
- `resource.changed()` after each change, which reloads the explorer (it `watches` every URI) and
  the open editors. A rename, move or delete closes the editors of what it moved, on every
  connection.

**The editors are view types of their fragments:**
- `files/text-editor`, the fallback at priority −10;
- `markdown/editor`, with the outline;
- `image/viewer`: real PNG, JPEG, GIF and WebP bytes shown as a data URL through the basic
  catalog's `Image`, a PNG's size read from its header; the scenario's text stand-in still works;
- `pdf/viewer`, with the PDF fragment's client half.

Each has a head with the title and Close. The text editors' `text` is a shared draft.

**What only a page can do** is the explorer's client half, `FileTransfer`. Upload writes each
picked file by URI into the current folder (`FileContent.writeBase64`, new, over the JSON API);
Download fetches the selected file's base64. The runtime's write marks the resource changed, so
every connection's tree shows the new file.

**The page:**
- editors open as tabs, the newest in front;
- **on phones (#635)**, below 700 px, one column: the tree, or the editor with "← Files", and
  larger tap targets;
- screenshots: `data/explorer-1…5-*.png` (tree and markdown, image viewer, renamed with
  properties, phone tree, phone editor), taken by `node scripts/run.ts browser`.

**Sources:**
- statewalker-platform `apps/files/fragments/system.files/client/`: `explorer.tsx`, `tree-view.tsx`,
  `selection.ts`, `commands.ts`, `properties.tsx`, `transfers.ts`;
- the fragments `image-viewer` and `markdown`;
- statewalker-shell-theia `protos/p3-explorer` (tree, open) and `p5-contributions` (Open With).

**Dropped:**
- multi-selection and the keyboard: A2UI's basic Button carries no modifier keys;
- drag and drop, the clipboard (Copy takes a target path), the context menu, the file panels;
- transfer progress, folders and chunking (a file travels whole as base64);
- i18n, and the `portable-text` and `s3` fragments.

## 13. shared-views and shared-views-react, shadcn/ui, Tailwind and DockView (`src/views/`, `web/`)

**Asked by the human on 2026-12-13:**
- integrate the view state with statewalker-shared's `shared-views` and `shared-views-react`,
  copying code where needed;
- use Tailwind and shadcn/ui for all the visualization;
- manage the UI in panels with DockView, styled with the same CSS tokens.

This lifts the round's rule "avoid dependencies" for the page: React 19, `@a2ui/web_core` 0.15.0,
DockView 8, Tailwind v4, and `class-variance-authority`, `clsx` and `tailwind-merge`. Like the
rest, they are `devDependencies`.

**Copied whole, not cut down.** Neither package is on npm (both are 0.0.0):
- statewalker-shared `packages/shared-views/src` → `src/views/shared-views/`, 2819 lines;
- statewalker-shared `packages/shared-views-react/src` → `web/shared-views-react/`, 1565 lines.

Both copies are taken at `9dc9573`, and each file names its source in its first line. Changes:
- relative imports `.js` → `.ts` or `.tsx`, so Node and Rolldown resolve them;
- `@statewalker/shared-views` → its relative path;
- three parameter properties → plain fields, since Node strips types but not syntax
  (`erasableSyntaxOnly`).

Their tests are not copied. Their own dependencies come from npm: `@statewalker/shared-baseclass`
0.1.6, `@a2ui/web_core`, React. The page code (`.tsx`) never runs in Node; the hosts import only
`src/views/`.

**The hub is shared-views' `ViewHub`**, behind `src/views/runtime-views.ts`. The fragments did not
change their shape: a view type is still `{ type, fields, load, components, actions, watches }`,
and handlers still work on a plain copy, `{ id, type, params, data, fields }`. The adapter maps it:
- **Every value a surface shows after it opens must be a field.** A shared-views object sends its
  `data` once, when the surface opens; afterwards only field writes travel. So a type now lists
  its app-owned keys in `data` (the tree, the outline, the status), and each becomes a
  `continuous` field. Subscribers' writes to those keys are refused by the hub's access policy
  (`not-writable`: `title`). The keys in `fields` stay `draft` fields, the last writer winning, but for those
  in `texts`: a write over someone else's change is refused, and `draftText` merges the two.
- **What `load` or an action changed is written back with `hub.write` by `app`**, key by key,
  compared with the copy it started from. A reload therefore never writes back a field it did not
  change, even when an action ran meanwhile. A write caused by a subscriber's action names that
  subscriber as its `cause`.
- **Actions are bound with `hub.handle(type, action)`.** `close` is bound for every type.
  - A handler that throws is answered as the refusal `unhandled`, with the detail
    `the handler failed: <message>`.
  - The run's status goes to its runner at `/meta/actions/<event>`, which the Button component
    shows.
- **The hub's `types` is a live Proxy over the registry**, so view types still come and go with
  the fragments (`prune` drops the objects of a removed type).
- **The snapshot is still refs plus subscriber fields**, reopened through `load`, and not
  `hub.serialize()`. A restore must recompute what a resource holds now, and drafts survive
  either way.
- **The client is shared-views' `ClientStub`**: the page's, and the scenario's "tab" and "agent"
  (`src/views/subscriber.ts` flattens its outcomes for the asserts). Reconnecting is `connect`
  again: its `hello` names the surfaces it keeps, and its pending writes are sent again.

**What the copy brought that §11 dropped**, at no cost to the fragments:
- object versions at `/meta/version`;
- refusals per writer, and the client stub's pending layer;
- run statuses;
- duplicate write ids after a reconnect.

**The page** (`web/app.tsx`, `web/components.tsx`, `web/platform.ts`, `web/ui/`, `web/styles.css`):
- **shared-views-react draws the surfaces** on `@a2ui/web_core`, which validates them strictly.
  `web/components.tsx` registers a shadcn/ui component for every type the fragments send:
  - A2UI's Text, Column, Row, Card, Button and TextField: the basic catalog's schemas, the page's
    rendering;
  - the app's Heading, Divider, Image and TreeRow, with JSON schemas whose `$ref`s point at A2UI's
    `common_types.json`, so web_core resolves their bindings and actions.

  The fragments' client halves stay plain DOM, one bundle each and no React of their own. `define`
  now names a component's props, and the page wraps the element in a React component.
- **shadcn/ui is copied, not installed** (`web/ui/`): Button, Input, Textarea, Label, Card,
  Separator, Badge, new-york style for Tailwind v4, without Radix (no `asChild`, a plain `<hr>`).
  The tokens are shadcn's neutral base, light and dark (`web/styles.css`).
- **Tailwind v4 builds with its CLI** in `scripts/build.ts` (`web/styles.css` → `build/app.css`),
  scanning `web/` and `fragments/`, so a client half's classes are found too.
- **DockView 8** (`dockview-react`) lays the surfaces out in panels:
  - the explorer docks on the left, and every other surface becomes a tab in the editors' group;
  - closing a tab runs the object's `close` action, which closes it on every connection, as the
    objects are shared. The explorer's tab only hides, and "Explorer" brings it back;
  - a surface the hub deletes closes its panel.
- **DockView's theme is built from the same tokens.** `.dockview-theme-shadcn` sets every `--dv-*`
  variable from a shadcn token: background, muted, border, ring, accent, popover. So the dark
  mode (`.dark` on `<html>`, the header's toggle) switches the panels with everything else
  (`data/explorer-6-dark.png`).
- **Phones (#635):** below 768 px, the page shows one surface at a time with a tab strip ("Files"
  and the open editors) instead of docking. A newly opened editor comes to the front.
- **Screenshots:** `data/explorer-1…6-*.png`, `browser*.png`, from `node scripts/run.ts browser`.

**What will surprise you:**
- **web_core accepts only UAX #31 identifiers as component ids.** The fragments name theirs with
  dots (`head.title`), so the adapter rewrites each id and each reference to one (`.` → `_`). A
  refused surface renders nothing at all; `pm.mirror.errors` in the page says why.
- **The views catalog has no List, Divider or Image, and Text is only `body` or `caption`.**
  - `list()` now emits a Column with template children, which the basic catalog allows.
  - `text(…, "h3")` emits the app's `Heading`.
  - Button takes `default`, `primary` or `borderless` only, so a selected tree row is the app's
    `TreeRow` with a bound `selected`.
- **`/meta` is the profile's** (`/meta/version`, `/meta/actions`). The image viewer's `meta` key
  rendered as `[object Object]` until it became `info`, and the adapter now refuses a type that
  declares `meta`.
- **A tree row moves when a folder above it opens.** A click on a row located before the
  re-render lands on the row that took its place. The runner waits for the new rows first, and a
  person could hit the same thing on a slow connection.
- **DockView moves overflowing tabs into a dropdown.** A tab that is open may not be visible.
- **The dev server must send `text/css`.** Without it, the browser refuses the stylesheet and the
  page renders unstyled.

## 14. apps/files ported: the files commands, the workbench chrome, S3 (`fragments/{explorer,workbench,s3}/`, `apps/files.ts`)

**Asked by the human on 2026-12-13:** port platform `apps/files` to this model, with menus,
settings panels, dialogs and notifications; allow S3 files; implement the same commands, and work
with the system through them (copy, read, delete, move, …).

**What is ported:**
- **The files commands, apps/files' set** (`fragments/system.explorer/api.ts`, `fragments/system.files/api.ts`):
  - open, open-with, open-file, editors-for, configure-default-editor;
  - read, write, stat, list, mime-type;
  - new-file, new-folder, rename, move, delete, duplicate;
  - copy, cut, paste, copy-to, move-to, drop;
  - refresh, collapse-all, reveal, copy-path, properties, new-panel, open-panel;
  - mount, unmount.

  Ids are `files/<name>`, URIs are `resource://<project>/<path>`, and a project is a mount.
  - With no `uri`, a command acts on the selection of the view last used: the explorer, or a file
    panel's several entries.
  - A move or rename takes the open editors along; a delete closes them.
  - `copy-to` and `move-to` cross projects by streaming each file (`ops.ts`), so S3 ↔ SQLite ↔
    a local folder work like within one storage.
  - A copy into its own folder takes a free name (`a copy.md`), and a folder never goes into
    itself.
- **The explorer** keeps one selected entry. File Properties follows the selection. File panels
  (`panel-<n>`) give a breadcrumb, sortable columns, several selected entries, keys, drag and
  drop, and a context menu.
- **The workbench** (`fragments/system.workbench/`), system.workbench's and system.settings' part that
  apps/files uses:
  - the menus (`menu()` contributions, a new contribution kind of `src/model/fragment.ts`);
  - dialogs and notifications (the `Workbench` adapter), shown by one view object, `workbench`,
    which the page draws as the menu bar, a modal and toasts;
  - the settings dialog: `setting()` and `settingsGroup()` contributions (in place of a
    fragment's `settingsSchema`, the first cut), values through the scope chain of §4, set in
    the User scope (the profile) or the Workspace one; see "The settings dialog" below.
- **S3** (`fragments/system.s3/`, `src/storage/s3/backend.ts`): a connection is a project
  `s3-<id>` whose storage spec is `{ backend: "s3", s3: { endpoint, region, bucket, prefix,
  pathStyle, accessKeyId, secretAccessKey } }`.
  - The backend is `@statewalker/webrun-files-s3`'s `S3FilesApi` over `@aws-sdk/client-s3`,
    registered on every host.
  - Commands: add, edit, remove, test, list, and the S3 Storages page. Add asks its fields in a
    dialog, the secret in a password field.
  - From apps/files: an edit that changes the endpoint, bucket, prefix or key id needs the secret
    again; an empty secret keeps the stored one; a write of no bytes still creates the object
    (`S3Files`).
- **The Files application** (`apps/files.ts`): files, workbench, explorer, markdown, image, pdf,
  s3. It is the page's default (`?app=`, `?runtime=`), and the page seeds a new runtime with a
  few files.

**Decisions:**
- **Menu items run commands; the page never does.** An item is `{ menu, command, title, group,
  when, key, args }`; the workbench object lists them, and the page's menu bar, context menus and
  keys send `run { command, args }` back to the object that showed them. Page-only items (mount a
  local folder, re-grant it) are the page's own, appended to File. Dark mode was one until §15
  made it a setting.
- **A dialog is an adapter call that waits; every answer is also an argument.** `ask` queues the
  dialog on the `workbench` object, every connection shows it, and the first `answer` resolves
  it. An agent answers the same way the page does, and scenario step 14 does exactly that. So
  the JSON API and agents never have to answer, each command takes its answer as an argument:
  - `name` for new-file, new-folder and rename;
  - `confirm: false` for delete, unmount and remove-connection (not from an agent where no policy asks
    about its calls);
  - `onClash` for copy-to, move-to and paste;
  - `op` for drop;
  - `editor` for open-with;
  - every field of a connection, for add-connection.
- **Actions that may ask run their command detached.** An action holds its object's queue (the
  `#serial` chain) until it returns. A command that waits for a dialog inside the explorer's
  `run` action would block the explorer, and inside the workbench's own action it could never
  be answered. The views' `run`, `drop` and button actions start the command and return; its
  failure becomes an error notification.
- **`Views.update(id, fields)` writes, then reloads without waiting.** Commands set the explorer's
  selection and open folders (reveal, collapse-all). A command may run inside one of the
  explorer's own actions, and awaiting that reload there would deadlock.
- **The S3 secret lives in the storage spec**, in the runtime's configuration (its Durable
  Object). It travels only to the files fragment's instance, which opens the bucket.
  - The runtime's `describe` and every S3 answer leave it out (`withoutSecrets`), and the
    dialog never shows it back.
  - It is not apps/files' vault family (`S3_CONNECTION_<ID>`): this prototype's vault seals
    values for the client only, and the files instance needs the key itself. A runtime that
    reads secrets from the vault is still open (below).
- **Project roots open by default; folders are closed by default.** The explorer keeps
  `expanded` (open folders) and `closed` (closed roots). A newly mounted storage therefore
  shows its files.

**What will surprise you:**
- **CellB took the AWS SDK's Node build.** CellB bundles `wrangler.jsonc`'s `main` with esbuild,
  with workerd's conditions but without the `browser` field. The SDK's Node runtime config then
  fails at the first request: `emitWarningIfUnsupportedVersion2 is not a function`. Rolldown now
  bundles both Workers with browser resolution:
  - `workerd/worker.js`;
  - `workerd/worker-node.js`, which `wrangler.jsonc`'s `main` names.
- **workerd refuses local addresses by default.** Its implicit `internet` service allows only
  public ones, so the generated config declares `internet` with `["public", "private", "local"]`
  to reach the test RustFS.
- **There is no DOMParser in a Worker.** The SDK's browser XML parser needs one, in the tab's
  Dedicated Worker and on workerd, so apps/files' minimal one is copied
  (`src/storage/s3/dom-parser.ts`).
- **The tab's Worker calls S3 from the page's origin.** The bucket needs CORS; the runs set it.
- **A hub that restores waited on itself.** File Properties' `load` reads the selection through
  `Views`, and on a wake the hub restores that very object. The Views adapter now uses the hub
  object as soon as it exists (`#hubNow`), not the promise of its restore.
- **Names with spaces.** `new URL()` escapes them (`roadmap%20copy.md`); `parseUri` now decodes
  the path.
- **A view that cannot reload must not crash the runtime.** A refused S3 key used to fail an
  editor's reload as an unhandled rejection that ended the process. Now it is logged, and the
  object keeps what it showed.
- **The dev server serves no WebSocket.** The page works only with `?host=browser` (CellB in the
  tab relays the hub). `serve node` and `serve cellb` answer the JSON API only.
- **HTML5 drag and drop does not answer synthetic mouse drags.** The runs check drops through
  `files/drop`; a test in the page dispatched `DragEvent`s with a `DataTransfer` instead.

**The settings dialog** (asked on 2026-12-13: settings registered in groups, like Theia):
- **Settings are contributions** (`src/model/fragment.ts`): `setting({ key, group, title,
  description, type, choices, order })` and `settingsGroup({ id, title, description, order })`.
  - A setting's `key` is one of the fragment's own `settings` (typed by `setting<typeof
    defaults>`, refused at contribution without a default); the registry keeps the full key
    `<fragment-id>/<key>`.
  - Groups are dotted ids: "files" is the parent of "files.explorer". A group named but not
    declared takes its last segment as title, and any fragment may add settings to another's
    group (`registry.settings()` gives the tree, parents first, by order then title).
  - The explorer's settings sit in Files › Explorer and Files › Editors, the markdown theme in
    Editor › Markdown.
- **Scopes as Theia's tabs: User and Workspace.** `SettingsApi` gains `set(key, value, scope)`,
  where `null` resets, and `inspect(key)`, which gives the value in each scope. User is the
  profile (every runtime of the user's), and Workspace is this runtime. `SetSetting` takes
  `scope`. The project scope stays reachable through the API (`setSetting` on a `project://`
  handle) but has no tab.
- **The dialog is the `settings` view object, drawn as a modal** (`web/settings-dialog.tsx`), not
  a panel. Its data is the group tree and every setting with its value, its source, and its
  value in each scope.
  - Search, the scope tab and the group on top are the page's own. Only `set` and `close` go
    back to the object.
  - Each setting shows a bar when the scope sets it, a reset button, and a note when the other
    scope sets it too. The "settings" menu's items (S3 Storages…) sit under the tree.
  - Like every view object, it is shared: the dialog opens and closes for every connection.
- **What will surprise you:**
  - A checkbox drawn from the object flips only when the object answers. Playwright's `check()`
    calls that a failure, so the run clicks it and waits for the change.
  - Reset removes its own button, and the focus with it, so the dialog's own key handler never
    saw Escape again. The dialog now listens on the window, unless a dialog above took the key.

**Dropped from apps/files:** the activity and status bars, the agent exposure
in `openapi.json`, a streamed `read`, keyboard navigation inside the tree, "apply to all" on
clashes, the dialog for unavailable mounts (an error row is shown instead), and the vault for S3
keys.

**Screenshots:** `data/files-0…11-*.png` (the settings dialog: `files-6-settings*.png`), `browser*.png`, from `node scripts/run.ts browser`.

## 15. Languages, and the user's preferences as settings (`fragments/system.l10n/`, `fragments/*.<locale>/`)

**Asked by the human on 2026-12-13:** integrate i18n and l10n, and make sure the user's
preferences are stored in settings.

**What is built:**
- **The l10n fragment** (`system.l10n`), system.l10n on this model: the `L10n` adapter
  (`locale()`, `locales()`, `translator(namespace)`, `menus(items)`). Also the setting `locale`
  in the Appearance group, choices computed from the bundles and each language named in itself.
  And `l10n/set-language { locale?, scope? }`: View > Display Language… asks in a dialog, and
  the choice is set in the User scope.
- **Bundles are contributions**, `messages(locale, texts, namespace?)` (`src/model/fragment.ts`),
  kept by the registry, the English inline at each use, so a missing text falls back to it.
  Wording follows apps/files' bundles where they had one.
- **A fragment's languages are sidecars** (asked on 2026-12-13, after the first cut kept them in
  each fragment's `messages.ts`): `system.explorer.fr` is a fragment of its own, in
  `fragments/system.explorer.l10n-fr/`, with a `messages.json` and `defineSidecar({ of, locale, messages })`.
  - `sidecarOf` on a fragment names its main fragment. A runtime loads the catalog's sidecars of
    its fragments without the application naming them (`sidecarIds`, `describe().sidecars`).
    `remove` of a sidecar excludes it (that language goes, the others stay), and `install` takes
    it back.
  - A sidecar's bundles are its main fragment's namespace and count as the owner's
    (`Bundle.owner`), so they win over a language pack's. A pack (`messages(locale, texts,
    namespace)` from any other fragment) only fills gaps.
  - 21 sidecars: de, fr, ru for explorer, workbench, l10n, s3, markdown, files, image, exported
    from the first cut's bundles. The explorer keeps one bundle of its own, English plural forms.
  - A change of a runtime's fragments now reloads every open view (`#commit`): a sidecar removed
    or installed changes texts, and before this the views kept the old ones until their next
    reload.
  - `test/sidecars.test.ts`; scenario step 14 removes the explorer's French sidecar (the
    workbench stays French, the explorer's items fall back to English) and installs it back.
- **Assets** (asked on 2026-12-13: "add assets"): files a fragment ships, a sidecar's per
  language.
  - A fragment lists the files of its `assets/` folder (`assets: [...]` on the fragment or in
    `defineSidecar`). The runtime knows only the names (workerd has no file system); the build
    copies the files to `web/build/fragments/<id>/assets/` and fails on a declared file missing
    or a file not declared (`copyAssets`, also checked by a test).
  - `L10n.asset(namespace, file)` gives the URL in the interface language: a sidecar's file for
    a locale of the chain, else the fragment's own (`assetUrl`). URLs are relative to the page's
    modules, as a client half's `module` is.
  - Menu items take `icon`: a name the page draws, or `"asset:<file>"` of the contributor,
    resolved by `L10n.menus`. The page draws an asset icon as a CSS mask in the text's colour, so
    it follows the theme like the named ones.
  - Used: the explorer's toolbar is icon buttons (`Toolbar`, its four icons copied from Lucide,
    ISC, in `fragments/system.explorer/assets/`), and New File / New Folder carry them in the File menu.
    The localized one: View > Display Language… shows a badge, "EN" from the l10n fragment,
    "DE", "FR", "RU" from its sidecars.
  - Biome skips `*.svg` (it lints them as HTML and asks for a title; these are masks, labelled
    by their buttons).
- **Resolution** after system.l10n:
  - for each locale of the chain (`fr-CA`, `fr`, then `en`), the namespace's own bundles, then
    language packs';
  - then the inline English.
  - Values are formatted by `Intl` (`formatMessage`, copied).
  - Added: plural forms by `Intl.PluralRules` (`items.one`, `items.few`, …), needed by Russian
    and by English's "1 item".
- **Keys the chrome derives** (`fragments/system.l10n/api.ts`): `menus.<menu>.<command>`,
  `menus.<menu>.title`, `settings.<key>.title|description|choices.<value>`,
  `settingsGroups.<id>.title|description`, and `page.*` for the page's own texts.
- **The runtime writes every text**: the workbench's menus, the settings dialog's data, the
  explorer's labels, properties, sizes (`size.KB`: "1,2 Ko") and dates (`Intl.DateTimeFormat`), the
  panels' status, the S3 page, the editors' buttons, every dialog and notification. A component's
  fixed label became data (`/labels/…`), because components are the same for every language.
- **The page holds no language and no preference.** The workbench object carries `locale`,
  `texts` (its `page.*` keys in that locale), and `theme`. The page's `Preferences` puts them on
  the document (`lang`, `.dark`), and `useT()` reads the texts with the English inline.
- **The user's preferences are settings in the profile.** The display language
  (`system.l10n/locale`) and the theme (`system.workbench/theme`, View > Toggle Dark
  Mode, `workbench/toggle-theme`) are set in the User scope, so they follow the user to each of
  their runtimes and survive a reload. Dark mode used to be the page's `useState`, lost on
  reload. The explorer's settings were already settings.

**Decisions:**
- **The runtime translates, not the page.** Its view objects are shared by every connection, so
  they speak the runtime owner's language: a runtime belongs to one user, and the language is
  that user's setting. Two people sharing one runtime would see one language.
- **The default language is English**, not the browser's. The page does not write the setting
  for the user; a choice is theirs.
- **Kept in English:** errors deep in the storages (S3's own messages, "Cannot move …"),
  commands' own titles (API metadata, not shown), and the file-type names (MIME types).

**What will surprise you:**
- **Intl's byte units disagree with themselves.** English short units give "7 byte", so sizes
  are bundle texts (`size.B`: "{n} B", "{n} o", "{n} Б") around an Intl-formatted number.
- **A pixel count must not be formatted.** "1024 × 768" became "1,024 × 768" through
  `formatMessage`; the image viewer passes the sizes as strings.
- **A fragment's client component takes string props only** (`web/components.tsx` declares each
  as a bindable string), so FileTransfer's labels are three props, not one object.

**Screenshots:** `data/files-6-french-menu.png`, `files-6-french-view-menu.png` (the French
badge), `files-6-french-settings.png` (the User scope
sets the language), `files-6-french-dark.png` (after a reload: still French, dark).

## 16. Files at par with apps/files: icons, a windowed explorer, several explorers, mount points, Markdown editors, browser storages on every host

**Asked by the human on 2026-12-13:** make the prototype match `apps/files` visually and
functionally: icons, Markdown editors on Portable Text and CodeMirror with a preview (the editor
selectable), and big folders (the explorer draws only what is on the screen). Asked while it was
built: mount the browser's own storages (OPFS, the File System Access API) on every host, not
only CellB in a tab; several explorers at once, each on its own folder; and a name and a mount
point for every mounted storage, editable in the settings.

**What is built:**
- **Icons**: `lucide-react` (`web/ui/icons.tsx`), coloured by kind after apps/files (folders
  amber, Markdown sky, JSON yellow, images fuchsia, code blue, PDF red). The runtime names an
  icon per row (`fileIcon` by extension, a storage's by backend); the page draws it. Tabs carry
  their surface's icon (`SurfaceTab`, DockView's own tab classes).
- **A windowed explorer.** The explorer object keeps the whole flattened tree in memory
  (`cachedTree`, keyed by the workspace's `generation`, the roots, expanded and closed folders,
  the settings) but publishes a window of it: `rows` for `offset … offset + count`, and `total`.
  The window is a field (`window: { start, count }`, default 200, at most 1000). The page's
  `FilesTree` draws only the rows on the screen (28 px a row, 40 on a phone), with
  10 rows of overscan, and asks `scroll` for 60 rows around them when they are not in the window.
  `selectedIndex` tells the page where Reveal put the selection, so it scrolls there.
  2000 files: 37 rows drawn (`data/files-12-big-folder.png`, `test/explorer.test.ts`).
- **Several explorers.** `files/new-explorer { at }` opens `explorer-<n>` on a folder
  (`params.root`); File > New Explorer and a folder's "Open in New Explorer". Each has its own
  expanded, closed and selected fields. Reveal goes to the last explorer that contains the URI,
  else the main one. The page docks a new explorer below the last, titled by its view
  ("Explorer: docs", `data/files-13-two-explorers.png`).
- **Mount points.** A project has a `name` (its id), a `title` and a `mountPoint`, the first
  segment of its URIs: `resource://<mountPoint>/<path>` (`Project.root`). `mountPointOf`
  validates it (`^[a-z0-9][a-z0-9-]*$`). A URI resolves to the project with the longest matching
  mount point, so mount points may nest. `files/edit-mount { name, title?, mountPoint? }`
  renames or moves one: the open editors and panels under the old root close, the main explorer
  follows. A taken mount point is refused. It is persisted in the runtime's configuration and
  survives a sleep (`test/mounts.test.ts`).
- **Settings groups with a view.** A `settingsGroup` may name a view object
  (`view: { id, type }`), which the settings dialog shows in that group's section. Files ›
  Mounts is one: the `MountsTable` component lists the mounts, each with Reconnect, Configure and
  Unmount, and mounts any kind of storage with the explorer's forms (`data/files-15-mounts.png`).
- **Browser storages on every host.** `page-opfs` (a folder of the page's OPFS) and
  `page-local` (a folder the person picked) are kept by the page, whatever runs the runtime.
  - The page connects a second WebSocket, `/ws/storage/<runtime>` (`servePageStorages`), and
    serves a FilesApi on it with `webrun-files-rpc` (`servePageFiles`). Bytes cross as
    `{ $bytes: base64 }` in JSON.
  - The runtime keeps the latest page (`PageFilesHub`, the `PageFiles` adapter); the files
    fragment routes a page backend's calls to it.
  - Both are kinds of storage in the explorer's Mount menus, on every host; Reconnect asks for a
    folder's access again after a reload. Checked on CellB in a tab (page step 19) and on the Node
    host (`serve node`, a throwaway script: a file the runtime wrote landed in the page's OPFS).
- **Markdown editors, selectable.** Three providers open `text/markdown`:
  - `markdown/editor` (default): CodeMirror with Edit, Split and Preview, the preview rendered by
    `marked` (`fragments/org.statewalker.markdown/render.ts`, copied). Images load through the runtime
    (`FileContent`), and file links open the resource. The layout is the page's
    (`localStorage`).
  - `portable-text/editor` (new fragment `org.statewalker.portable-text`): a rich-text editor on
    `@portabletext/editor`, with its toolbar, converting Markdown in and out
    (`data/files-14-rich-text.png`).
  - `files/text-editor`: CodeMirror alone, also used for JSON, code and plain text
    (`CodeEditor`, `src/a2ui/code-editor.ts`, copied from apps/files).

  The setting `system.explorer/markdownEditor` (Files › Editors; `system.files/…` since §20) picks the default. Open
  With offers the others (`test/editors.test.ts`).
- **A client component's contract grew** (`src/a2ui/client.ts`): `render` gets an instance
  context (`write` a field, `action` on the surface) and may return `{ element, update, dispose }`,
  so an editor keeps its DOM and cursor across model updates. `draftText` batches local edits
  (120 ms) into field writes and tells its own echoes from other subscribers' writes.
- **One build for the page and every client half** (`scripts/build.ts`): Rolldown with one
  entry per half, so React, CodeMirror and the UI kit are shared chunks, not copied into each.

**Decisions:**
- **The window is the view object's, not the page's.** The rows stay data the runtime computes,
  so an agent reads the same window and can scroll it. The cost: the window is shared, so two
  tabs on one explorer scroll together (the per-connection state of "Open" below).
- **A mount point is not the project's name.** Renaming a storage must not change its URIs, and
  moving its URIs must not lose its configuration, so they are two fields.
- **Page storages go through the runtime**, not around it: the runtime is the only one that
  runs commands, so it calls the page as it calls any backend. A storage kept by a page works
  only while a page of that browser is open: else its calls fail with "This storage is kept by a
  browser (…): open the app there" after 30 s at most, shown as the explorer's error row.
- **The editor choice is a setting** (Workspace or User scope), not a per-file association,
  which `associations` already is.

**Dropped:** windowing the file panel (it lists one folder; apps/files does not window it either),
translations of the new texts (they fall back to English), and Portable Text's image upload.

**What will surprise you:**
- **A row out of the window is not in the DOM**, so a test or an agent clicking it must scroll
  first (step 19 scrolls back to the top before it collapses `big`).
- **The Portable Text half is 1.5 MB**: the editor and its toolbar are its own; React comes from
  the shared chunk.
- **Chromium's own file input speaks the machine's language** ("Sélect. fichiers" in the
  screenshots): it is the browser's, not the page's texts.

**Screenshots:** `data/files-12-big-folder.png`, `files-13-two-explorers.png`,
`files-14-rich-text.png`, `files-15-mounts.png`; `files-1-tree-and-markdown.png` shows the icons
and the split editor.

## 17. The user's mounts in their profile, storage keys in their vault (`src/cells/runtime-cell.ts`, `src/vault/`, `web/vault.tsx`)

**Asked by the human on 2026-12-13:** make sure every mount (S3 and the others) is stored in the
user's settings and vault. Decided with the human: a mount follows the user to every runtime of
theirs, and a runtime's own database storage stays the runtime's.

**What is built:**
- **The user's mounts are in their profile**, the setting `runtime/mounts`: every project whose
  storage is outside the runtime (any backend but `sqlite`: S3, a host folder, a browser's
  storage). A runtime's configuration keeps only its own projects (its database storages, whose
  files live in that runtime).
  - `RuntimeApi.addProject`, `updateProject` and `removeProject` are async and write the right
    place. A runtime reads the user's mounts at the first call after a wake, and again when a
    connection opens.
  - A mount whose name or mount point a runtime's own project has is not shown there (its own
    win).
  - `test/user-mounts.test.ts`: alice's runtimes share a mount, bob's does not; a move in one
    and an unmount in another reach the rest at their wake.
- **A secret in a mount is a reference to the user's vault**, `vault:<key>`: an S3 storage's key
  is `vault:mounts/s3-<id>/secretAccessKey`. The files fragment fills references in for each call
  to its instance (`Vault.fill`), so no stored spec holds a key.
- **The vault stays opaque to the server** (§4): the profile stores its header and sealed values.
  The runtime asks a page to seal (`Vault.put`) and to unseal (`fill`), over the page's storage
  connection (`/ws/storage/`, §16), and keeps an unsealed secret in memory until it sleeps.
  - `vaultAgent(password)` (`src/vault/vault-client.ts`) answers those requests for any client:
    the page, the tests, the scenario. It creates the vault on the first seal when the profile has
    none, and keeps the data key in memory once unlocked.
  - The page asks for the password in its own dialog (`web/vault.tsx`: "Create Your Vault" or
    "Unlock Your Vault"), so the password never reaches the runtime. File > Lock Vault forgets the
    key.
  - With no page holding the vault, a call that needs a key fails with "The vault is locked: its owner has to open
    the app in a browser and unlock it", and the explorer shows it under the storage.
  - Removing an S3 storage deletes its key from the vault (`vaultDelete` on the profile).
- Scenario step 15 connects a vault agent as a page would (`connect(runtime, "storage")` on every
  host). It checks that the bucket's mount is in alice's profile with a reference in place of the
  key, and that the vault entry holds no clear key. After a restart, the key comes back through
  the page, and alice's other runtime has the bucket while bob's does not. The page step answers
  "Create Your Vault" when carol saves her bucket (`data/files-7-vault.png`).

**Decisions:**
- **A mount is the user's, not the runtime's**: storages outside the runtime are the person's
  (their bucket, their folder), so every runtime of theirs mounts them. A database storage holds
  one runtime's files, so it stays there.
- **The page unseals, the runtime keeps the secret in memory.** This answers "server halves that
  need a secret" (below): a client delivers the secret on request, and only while a page of the
  user holds the unlocked vault. The cost: a runtime woken with no page connected cannot open the
  bucket until one connects.
- **The runtime reads the mounts, nothing pushes them.** A change made in one runtime reaches the
  user's other awake runtimes at their next connection or wake, not at once. The profile knows no
  runtimes, and waking every runtime of a user to tell them is worse.

**What will surprise you:**
- **The browser run prefers the machine's Chrome.** Playwright's headless shell closes the tab
  when the CellB worker writes to a picked folder (step 12's `local` storage), with no error in
  the page; Chrome does not. `CHROME=/path` still chooses.
- **RustFS's key ID and key can be the same string** (`rustfsadmin`), so "the key is not in the
  answer" is checked on the reference, not by searching for the key's text.

## 18. Four explorer fixes (branch `fix/explorer-ui`, merged here)

**Reported by the human on 2026-12-13, with screenshots.** Each fix, and what caused the bug:
- **Open With's dialog was broken**: five choices in one row of buttons overflowed the dialog,
  and the editors were named by id (`markdown/editor`).
  - A dialog with more than three choices now lists them as a column, with Cancel below
    (`DialogView`, web/workbench.tsx).
  - Editors are named as people say them, in Open With and in File Properties (`editorName`:
    "Markdown Editor (source and preview)", "Rich Text (Portable Text)", "Text Editor", "Image
    Viewer", "PDF Viewer").
- **Clicking a file whose editor was open did nothing visible**: `Views.open` finds the open
  object, so no surface came, and the page had nothing to react to.
  - The workbench gained `focus(surfaceId)`, data `focus: { id, n }`. Opening an editor, new or
    open, calls it, and the page brings that view to the front (`useFocus`: DockView's
    `setActive`, or the phone's stack).
- **The explorer's toolbar icons were blank**: §16's shared-chunk build moved `Icon` into
  `build/chunks/`, and it resolved asset icons against its own module's URL, so every mask
  404'd. The page's entry (build/app.js) now sets the base (`setAssetBase`).
- **Upload was the browser's file input** under the tree. It is now two commands: `files/upload
  { uri?, files: [{ name, base64 }] }` and `files/download { uri? } → { name, base64 }`. They are
  menu items with icons (the toolbar, File, and the context menu of folders and of files).
  - A menu item may name what the page does around its command (`page: "upload" | "download" |
    "copy"`, web/page-actions.ts). Upload picks the files in the click (a user gesture, as the
    browser asks) and sends them; Download saves the answer; Copy writes the answer's `text` (else
    `uri`) to the clipboard, the write started in the click with the text promised (Safari). An agent or the JSON API calls the commands
    with the files itself.
  - The explorer's client half (`FileTransfer`) is gone.

Tests: `test/editors.test.ts` (Open With's labels; the focus of an open file), `test/explorer.test.ts`
(upload into a file's folder, download, a folder refused). Page step 20 checks:
- every toolbar icon's file loads;
- clicking an open file shows its tab;
- Open With lists the editors by name;
- upload works from the toolbar and from a folder's context menu (Playwright's file chooser);
- Download saves the file (`data/files-16-open-with.png`, `files-17-toolbar.png`).

## 19. Editors save by themselves; Properties comes to the front (branch `feat/autosave-properties`, merged here)

**Asked by the human on 2026-12-13.**
- **Auto-save** is a property of a view type, not of each editor's client: `autosave: "save"`
  (`ViewType`, src/views/runtime-views.ts) names the action a subscriber's writes run once typing
  pauses for `AUTOSAVE_MS` (500 ms). The text editor, the Markdown editor and the rich-text editor
  set it. Done in the runtime, it saves what any subscriber types (a page, an agent writing
  `/text`), and a page closed mid-typing loses nothing the runtime received.
  - The catch: the save writes the file, the file's change reloads the editor, and the reload put
    back the file's text, taking away what was typed during the save. `RuntimeViews` now counts a
    subscriber's writes per object and the writes each run of the autosave action covered; while
    some are not covered, a reload keeps the fields as typed. The manual Save (button, Mod-S) is
    the same action and counts the same way.
  - Closing an editor with writes not yet saved runs the save first. `close` now runs in the
    object's chain, after its pending actions.
  - Last writer wins, as before: a change of the file from elsewhere while typing is overwritten
    by the next save.
- **Properties** (`files/properties`) revealed the file and opened the panel, but an open panel is
  not loaded again by `Views.open`, and nothing brought it forward. It now reloads an open panel
  and calls `Workbench.focus` (§18), so the panel shows the file named and comes to the front, in
  DockView and in the phone's stack.

Tests: `test/editors.test.ts` (typing saves; typing during a save is kept), `test/explorer.test.ts`
(Properties on a second file while open; focus). Page step 21: typing writes the file with no
Save; at phone width, the context menu's Properties shows welcome.md
(`data/files-18-properties-phone.png`).

## 20. One edge, a closed client surface (`src/hosts/edge.ts`, `src/cells/rpc.ts`)

**Asked by the human on 2026-12-13:** start N0 of the consolidated specification (notes
`2026/2026-12/2026-12-13/platform-spec-consolidated.md`): T1 (one edge), T2 (client halves stop
calling adapters), T3 (no secret in clear anywhere on disk). Branch
`prototype/platform-model-edge`, from §17's commit, then merged with §18.

**Before:** the Worker answered `POST /api/<runtime|fragment|profile>/<method>`, and each Durable
Object ran any method of its cell by name. Anyone reaching the Worker could read a profile
(`dump`), delete a vault entry, or call a fragment's server half without its runtime. The page's
client halves called adapters' methods (`call(uri, "files/content", "writeBase64", …)`), and
bytes travelled as base64 in JSON.

**What is built:**
- **The methods each Durable Object answers, by caller** (`src/cells/rpc.ts`): `edge` (the
  public JSON API, the app runtime only: `run`, `describe`, `commands`, `clientModules`, `create`,
  `install`, `remove`), `host` (the content route's `readContent` / `writeContent`), `internal`
  (the runtime calling its profile and its fragments' instances), `debug`. `dispatch` refuses
  any other method on every host, so a stub typed by these lists (`src/cells/env.ts`:
  `call<K>(method, args)` takes the method's parameters and gives its result) is the only way in.
- **One edge, host-free** (`src/hosts/edge.ts`): the Worker's `fetch`, the in-process host's
  `fetch` and the dev server answer through it. The profile and the fragment instances have no
  route. The debug routes (`POST /debug/<kind>/<method>`, any listed method) answer only when the
  Worker's `DEBUG_API` is "1": workerd's generated config, a CellB project folder written for the
  run (`data/cellb-project/wrangler.json`, `vars`), `?debug=1` for the tab's CellB, and
  `localHost(catalog, { debug: true })`. The scenario inspects through them (`viaFetch`), and
  `serve` never sets it.
- **The content route**: `GET`/`PUT /api/runtime/content?name=<runtime>&uri=<resource>`, a
  resource's bytes with its MIME type, through the runtime's own contract `runtime/content`
  (`Content` in `src/model/runtime-api.ts`), which the files fragment provides with its
  `FileContent`. A client half gets `run(command, args)` and `content.read` / `content.write`
  (`src/a2ui/client.ts`), never the runtime's methods. The PDF viewer and the images of the
  Markdown preview and the Portable Text editor use it. `FileContent.base64` and `writeBase64`
  are gone; the commands that carry bytes in JSON (`files/read`, `files/write`, §18's
  `files/upload` and `files/download`) convert with `src/model/base64.ts`.
- **T3 checked:** §17 had already put S3 keys in the vault. `test/user-mounts.test.ts` now also
  checks that the key is in clear in none of the disks (the profile, the runtime, the files
  instance that used it), through `dump` on each (debug).
- Tests: `test/edge.test.ts` (closed routes, debug only when served, `dispatch` on every call,
  the content route). All four hosts pass, and `serve node|cellb` answers 404 for the profile, fragment and debug routes.

**Decisions:**
- **Debug routes, not a second API.** The scenario checks the model itself (outlines, views,
  disks) through adapters a client must not reach. They stay reachable for checks behind one
  switch, off unless a run turns it on, rather than kept public or removed with the checks.
- **The JSON API stays `POST /api/runtime/<method> { name, args }`.** The consolidated spec
  sketches `/runtime/<name>/…` paths; what closes the edge is the list of methods, not the URL
  shape, and the page, the runner and CellB's relay keep working unchanged.
- **The page's storage connection already carries the vault** (§17), so T1's "one page-services
  connection" needed no change: `/ws/storage/<name>` is it.
- **Whole bytes, not a stream.** `readContent` returns the resource's bytes over DO RPC, as
  `FileContent.bytes()` reads them. Streaming the route is possible later without changing a
  client half.

**What will surprise you:**
- **CellB on Node reads a project's config from its folder only** (`loadProject(folder)`), so the
  run writes `data/cellb-project/wrangler.json` with `main: "../../workerd/worker-node.js"` and the
  `DEBUG_API` var; `serve cellb` loads the repository's `wrangler.jsonc`, without it.
- **An image in a client half is an object URL now** (`URL.createObjectURL(new Blob([bytes]))`),
  not a data URL; the image viewer's view object still sends a data URL, built by the runtime.

## 21. Tokens at the edge, the authorizer in the runtime (`src/auth/auth.ts`, N1)

**Asked by the human on 2026-12-13:** implement N1 of the consolidated specification (§12 there:
Biscuit at the edge, the authorizer facts, read-only sharing, agent tokens, audit), test-first.

**Before:** anyone reaching the edge could create, read and change any runtime; a view connection
said who it was in its own `hello`.

**What is built:**
- **Tokens** (`src/auth/auth.ts`, on `@statewalker/webrun-biscuit` 0.3.1, pure TypeScript): a
  session token `user(u); session(id); expires(date); check if time($t), expires($e), $t < $e;`,
  signed with the gateway's root key (`AUTH_SECRET_KEY` / `AUTH_PUBLIC_KEY`, hex bindings: Q2's
  answer, the Worker holds it). `POST /auth/dev-login { user }` issues one when `AUTH_DEV` is "1"
  (Q1's answer for now: a development issuer). Every value goes in as a parameter (`datalog`).
- **The edge checks the token** (`Authorization: Bearer`, or `?token=` on a WebSocket's URL and
  nowhere else, since content is served from the platform's own origin):
  missing, forged or expired is a 401 before any Durable Object is reached. `/debug/*` needs none.
- **The runtime authorizes** (`RuntimeCell.entry(token, name, method, args)`, the edge's one
  call for the public API and the content route; `admit(token, name, kind)` for connections).
  Facts: `runtime`, `owner`, `operation` (the method, `read-content`, `write-content`, `view`,
  `storage`), `needs` (read / write / admin), `command` with `class` and `exposed`, `resource`,
  `time`, and the access list as `right(user, runtime, level)`. Policy: the owner holds admin,
  others what the list gives; a level covers the ones below it. Deny by default.
  - `create` is allowed only when the token's user is the requested owner, and its id is the
    routed name; `install`, `remove`, `share` and the storage connection are the owner's (admin).
  - `share(user, level | null)` (a public method) writes the access list into the runtime's
    configuration (`config.access`).
  - A refusal is a reply (`{ status, error }`), not an error, so its status survives DO RPC.
- **Commands say what they need** (`commandToken(id, { access, expose })` in
  `src/model/tokens.ts`, carried to the registry): `access` "read" / "write" (default) / "admin",
  and `expose` ("agent", "mcp"). `files/read`, `stat`, `list`, `mime-type` are read and exposed;
  `files/write` and `files/delete` are exposed writes; `files/editors-for` and `download` read.
- **Read-only connections:** the view hub's client ids are pinned by the server to
  `<user>/<claimed id>` (shared-views `ServeOptions.clientId`), and a user given "read" is in the
  hub's read-only set: every field is `canWrite` false (marked `readOnly` in the surface), and a
  new `AccessPolicy.canRun` refuses its actions (`not-writable`).
- **Agent tokens** are attenuated by their holder: `attenuate(token, 'check if operation("run"),
  command($c), class($c, "read"), exposed($c, "agent");')`. A later block that adds `user("root")`
  or `operation("run")` counts for nothing: the authorizer trusts the first block and its own facts.
- **Audit:** each decision is one line (`AuditLine`: id, time, user, runtime, operation,
  command, resource, decision, reason), kept in memory (500), read by the debug method `audit`.
  Never the token.
- **Every host signs in:** the runner makes a key pair per run (workerd text bindings, a CellB
  project folder's `vars`, also for `serve cellb` now); the tab's CellB makes its own; the
  in-process host its own (`login(user)`, `connectWith(token, name, kind)`). The scenario
  (`viaFetch`, `devLogin`) and the page (`web/platform.ts`) sign in as the runtime's user, the
  first part of its name (`alice/files` → alice).
- Tests: `test/auth.test.ts` (401s; Alice and Bob; read sharing with refused writes and actions;
  an agent token and a widening attempt; audit lines). All four hosts pass; `serve node|cellb`
  answer 401 without a token, and refuse Bob's WebSocket to Alice's runtime.

**Decisions:**
- **The authorizer runs in the runtime, the signature is checked at the edge too.** The runtime
  holds the facts (owner, access list, command classes); the edge refuses a bad token before
  waking a Durable Object. Both verify: a VerifiedBiscuit does not cross RPC.
- **Expiry is read at the edge** (`expires` fact) and checked again in the authority block's
  check: an agent token's own checks would fail at the edge, which has no request facts.
- **A reader cannot run any view action**, including `close` and a click: the hub is shared, and
  every action changes what the other connections see. Per-user views stay deferred (spec §12.4).
- **The in-process `connect` and `api` stay unchecked**: they are the tests' direct access to
  the cells, like the debug routes. Everything from outside goes through `edge` and `admit`.

**What will surprise you:**
- A runtime that does not exist answers 403 to everyone but `create` (no owner to match): the
  page's boot (`describe`, then `create` on failure) still works.
- Revocation (session ids listed in the profile) is not built; tokens last an hour.
- A Biscuit date term is seconds since the epoch as a `bigint` (`expires` read at the edge).

## 22. MCP over a runtime's commands (`src/hosts/mcp.ts`, N2)

**Asked by the human on 2026-12-13:** implement N2 of the consolidated specification (§13 there:
agents over commands, MCP), test-first.

**What is built:**
- **`POST /mcp/<user>/<name>`** (`src/hosts/mcp.ts`, routed by the edge under the token of N1):
  MCP's Streamable HTTP transport, stateless: one JSON-RPC message per POST, a JSON reply, no
  session id, no event stream (GET and DELETE are 405). `initialize`, `ping`, `tools/list`,
  `tools/call`; notifications get 202.
- **Tools are the `mcp`-exposed commands** (`commandToken(id, { expose: ["mcp"], input })`),
  named provider-safe (`files/new-file` → `files_new-file`), listed by the runtime's `tools()`,
  run by its `tool(name, args)`. A command without `mcp` is not listed, and calling it by name is
  a JSON-RPC error (`Unknown tool`, -32602).
- **Each tool's input schema is on its token** (`input`, a JSON Schema: `src/model/json-schema.ts`
  holds the type and the small check). The arguments are checked before `run`: a wrong one is a
  tool result with `isError` that names the field.
- **N1's checks apply:** a tool call goes through `entry(token, name, "tool", …)`, authorized as
  `operation("run")` with the command's `class` and `exposed` facts; listing is
  `operation("tools")` (read). A read-only agent token:
  `check if operation("tools") or operation("run"), command($c), class($c, "read"), exposed($c, "mcp");`.
  A refusal is a tool result with `isError` ("alice may not run files/write on alice/notes").
- **A dialog with nobody to answer fails at once:** `Workbench.ask` throws
  `unavailable: no page to ask "…"` when the view hub has no connection (`Views.connections()`,
  counted by `RuntimeViews.serve`). It used to wait forever. The agent passes the answer as an
  argument (`files/new-file` with `name`), except a yes: an agent's `confirm: false` is taken only
  where a policy (`AgentGate`) asks about agents' calls (statewalker-platform#912).
- Exposed now: `files/read`, `stat`, `list`, `mime-type` (read), `files/write`, `files/delete`,
  `files/new-file` (write).
- Tests: `test/mcp.test.ts`, with the official MCP SDK client (`@modelcontextprotocol/sdk`, a
  devDependency: the client only, the server is ours) over the in-process edge. It covers listing
  with schemas, calls, a page that sees the new file, an unknown tool, wrong arguments,
  "unavailable", a read-only agent and Bob refused. Scenario step 16 runs the same JSON-RPC on
  node, workerd and CellB (the browser run has no raw edge to post to).
- **Since statewalker-root#921** the server speaks MCP 2026-07-28 (`packages/core.edge/src/mcp.ts`, now `packages/core.host/src/edge/mcp.ts`):
  no `initialize` or `ping`; `server/discover`, `tools/list`, `tools/call`, each request with its
  version and capabilities in `_meta` and its method in headers; `ask-user` and Ask approvals come
  back as input requests. The official client is `@modelcontextprotocol/client` (v2).
- **Since §38** (statewalker-root#834) the server is at `/runtimes/<user>/<name>/mcp`, under the
  runtime's one prefix; `/mcp/<user>/<name>` is its alias for one release. A command can also be
  exposed to plain HTTP (`commands/<id>`, declared routes), and the runtime's OpenAPI document
  lists `mcp` for a caller who may run one of its tools.

**Decisions:**
- **Exposures as a list, access as a level, both on the token**, not the ADR's
  `exposures: { agent: level, mcp?: true }` object: the authorizer needs the level for every
  caller (a page too), and the exposures only say who else may run the command.
- **Hand-written JSON-RPC, not the SDK's server:** four methods, no session, and it runs
  unchanged in the Worker, CellB and the tab.
- **JSON Schema by hand, no Zod:** the tokens are plain data the authorizer and MCP both read; a
  validator library can replace `validate` when the schemas grow.

**Connecting Claude Code** (on `serve node`): get a token with
`curl -s -XPOST localhost:8080/auth/dev-login -d '{"user":"alice"}'`, then
`claude mcp add --transport http alice-files http://127.0.0.1:8080/mcp/alice/files --header "Authorization: Bearer <token>"`.
Not run in this session: the tests use the SDK client instead.

## 23. The platform across HTTPeers (`src/hosts/peers.ts`, N3)

**Asked by the human on 2026-12-13:** implement N3 of the consolidated specification (§14 there:
HTTPeers as the communication layer), test-first. Q5 was taken with the spec's default: only
HTTP data crosses (the public API, the content route, MCP); the view connection does not (the
edge answers 404 to a WebSocket from a peer).

**What is built:**
- **`servePlatform({ link, issuer, edge })`**: the platform's host serves its edge to the peers
  on an HTTPeers link (`serveFetchOverLink`, @statewalker/httpeers-bridge). HTTPeers checks first
  (`withAccess`, @statewalker/httpeers-access): a mesh membership token (`x-httpeers-token`,
  minted by the hub for that peer, bound to the peer the transport proved) whose role the rules
  let call the platform (`capability("platform:call") <- role("member")`). Without one: 401
  before the platform sees the request.
- **The proven peer becomes a fact:** `edge(request, env, peer)` passes it, as a separate
  argument and never read from a header, to `entry`, and the authorizer adds `peer(<id>)`. A
  request over plain HTTP has no peer fact.
- **A grant is the owner's token narrowed to a peer:**
  `attenuate(alice, datalog\`check if peer(${machine});\`.raw('check if operation("run"), command($c), class($c, "read");'))`.
  It works only from that machine and only for read commands. Used over plain HTTP it is refused
  (403). Without it, the edge refuses (401).
- **Revocation:** `revoke(token)` (owner only) stores the token's last block's revocation id in
  the runtime's configuration (`config.revoked`). The authorizer refuses that token, and any
  token narrowed from it, with a 401. The owner's own session is untouched.
- **`peersFetch({ link, membership })`**: the calling side. `/peers/<peerId>/<path>` goes to that
  peer as `/<path>`, with this peer's membership token (`createRemoteOverLink`).
- `attenuate(token, code, params)` takes the `datalog` template's parameters, so a peer id is
  never spliced into a check.
- Tests: `test/peers.test.ts`, two peers in one process over `pairedLinks` (MessageChannel, the
  identities asserted at construction). Covered: a granted `files/list`; no grant; a write with a
  read grant; the grant over plain HTTP; a peer without membership; revoking by the owner only;
  the next call refused.

**Decisions:**
- **Two checks, two owners:** the mesh decides who may reach the platform at all (membership,
  roles); the runtime decides what a caller may do (owner, access list, the grant's checks). The
  runtime never reads the mesh token, and HTTPeers never reads the platform token.
- **The peer id is an argument of `edge`, not a header:** a Worker reached over plain HTTP could
  be sent any header; only the code that serves the HTTPeers link can say which peer it is.
- **Revocation lives in the runtime's configuration**, not in the profile as the spec sketched:
  a grant is per runtime, and the authorizer already reads that configuration.

**What will surprise you:**
- **No second machine:** the test runs both peers in one process over MessageChannel, not over
  libp2p. `httpeers-libp2p` (`servePeer`) is the transport for that; the handler contract is the
  same `FetchHandler`.
- **A Worker host (workerd, CellB) is not a peer yet:** a peer-serving process in front of it
  would need a trusted way to pass the proven peer (a shared secret, a service binding). The
  in-process host (`localHost`) is the peer here.

## 20. The explorer by keys, in a tree or a list; the files fragment owns every file operation (branch `feat/explorer-nav`, merged here)

**Asked by the human on 2026-12-13** (the items noted then, two bugs, and a change of who owns
what).
- **The explorer** (`fragments/system.explorer/views.ts`, `web/files-components.tsx` `FilesTree`):
  - two modes per explorer (field `mode`): the tree, and a list of one folder (field `folder`,
    `..` first; the main explorer's list starts at "All folders");
  - each row shows a compact date (the time today, the day this year, else the short date), the
    size, and a "…" button opening its context menu: shown on touch screens
    (`pointer-coarse:`), on hover elsewhere; container queries hide the date, then the size, in a
    narrow panel;
  - a breadcrumb over the rows: each crumb goes to its folder, and its chevron lists the folders
    beside it (the projects beside a project's root); the middle crumbs fold into "…" under
    360 px;
  - keys, in both modes. The runtime moves the cursor (it holds the whole tree; the page holds a
    window of it): `move {by | "first" | "last", extend}`, `left`, `right`, `toggle`, `select`
    (all, or none with Escape), `go`, `mode`. F2 renames in place on the page, then runs Rename
    with the name. **Unlike the note:** the cursor (`selected`) is on the view object, so every
    connection sees the same one, as the selection (`selection`, now several) already was.
- **File Properties follows the view in front.** The page reports its active DockView panel (or
  the phone's view) as the workbench's `activate`; the explorer keeps the last view with a file
  (an editor: `params.uri`) or a selection (an explorer, a panel) and shows that. Properties
  itself, or the settings, in front change nothing.
- **A PDF from a picked folder crashed `serve`**: `Unterminated string in JSON at position
  97950`. Chrome sends a long WebSocket message as a text frame without FIN and continuation
  frames; `scripts/ws-server.ts` took each frame as a message. It now joins them
  (`test/ws-server.test.ts`). A frame that is not JSON is now a warning in `PageFilesHub`, not a
  host gone.
- **Picked folders were gone after a restart of `serve node`**: the Node host kept every
  object's storage in memory, so the user's profile (and the mounts in it, §17) went with the
  process. `localHost` takes a storage per object; `serve node` gives it SQLite files in
  `data/serve-node` (`scripts/file-do-storage.ts`, `test/serve-restart.test.ts`). A picked
  folder's handle is now a UUID (the IndexedDB key, in the mount's spec), not the mount's name.
  After a reload its access is asked again by a **Grant Access** button in its error row (a
  click is the user gesture the browser asks for: `GrantButton`, `grantFolder`).
- **The files fragment owns the operations on files; the explorer only lays them out.**
  - The commands that open (`files/open`, `open-with`, `open-file`, `editors-for`,
    `configure-default-editor`) and that change files (new file and folder, rename, move,
    delete, duplicate, copy, cut, paste, copy-to, move-to, upload, download, copy path, mount,
    edit mount, unmount) moved to `fragments/system.files/` (`api.ts`, `operations.ts`, `editors.ts`,
    `ops.ts`), with their texts and the settings "Confirm delete", "Markdown editor" and "Editor
    associations" (now `system.files/…`). The ids did not change.
  - **No list of editors.** A provider may declare a `title` and `extensions`
    (`src/model/fragment.ts`, `registry.ts`: it takes a resource by MIME type or by name
    ending). Each viewer declares itself: the Markdown and rich-text editors (`.md`,
    `.markdown`), the image viewer, the PDF viewer (`.pdf`), the text editor (anything, last).
    Open With, File Properties and the setting's choices name them by that title
    (`files/editors-for` answers `name`; a sidecar may translate `providers.<id>`).
  - The seam is `FileSelection` (files' `api.ts`), which the explorer provides: the selection a
    command takes when given no `uri`, where new entries go, `reveal`, and `moved`, `removed`
    and `refresh` so the explorers and panels follow a rename, a delete or a mount change. The
    files commands work without it (an agent passes `uri`).
  - The explorer keeps its layouts and their commands: Show Explorer, New Explorer, panels,
    Reveal, Properties, Refresh, Collapse All, and Drop (which asks Copy or Move, then runs
    files' `copy-to` or `move-to`). The URI helpers both use are `src/model/uris.ts`.
- **Menus over DockView's sashes**: a context menu crossing a split's sash could not be clicked
  (the sash is z-index 99, the menu was 50).

Tests: `test/explorer-nav.test.ts` (list mode, keys, breadcrumb, Properties following the view in
front), `test/ws-server.test.ts`, `test/serve-restart.test.ts`, `test/model.test.ts` (a provider
by extension). Page step 22: keys and Shift, F2 in place, the row's "…", list mode and a
breadcrumb sibling, Properties following the tab in front (`data/files-19-row-menu.png`,
`files-20-list-mode.png`).

## 24. The caller's token travels with the call; the profile is written only under its owner's (#185)

**Found** while researching statewalker/statewalker-root#766: Bob, given `write` on `alice/files`,
ran `workbench/set-setting` with `scope: "user"` (or Toggle Theme, or the Settings view's action)
and wrote **Alice's profile**, which every runtime of hers reads. The authorizer at `entry` saw a
`write` command and allowed it; the token was dropped there, and the profile write ran with the
runtime's authority.

**What is built:**
- **The caller's Biscuit token goes with the call, on the server only.** `entry` passes it to
  `run` / `tool`; `CommandScope.caller` holds it; `withCaller` (`src/model/fragment.ts`) makes a
  command's `runtime.run` act for the same caller.
- **A view connection's token stays on the server.** `admit` hands it back to `serve`; the view
  hub keeps it per client id (`#tokens` in `src/views/runtime-views.ts`) and an action runs under
  the token of **the connection that ran it** (`by`), not the object's creator: view objects are
  shared, so a token stored on the object would let Bob act as Alice. No frame, view object,
  reply or audit line carries a token (`test/profile-write.test.ts` checks the frames).
- **The protected operation authorizes itself.** `Settings.set(key, value, "user", { caller })`
  runs `authorizeProfileWrite` (`src/auth/auth.ts`): `operation("profile-write"); profile(owner);
  allow if user($u), profile($u);`. No caller is a 401, another user a 403 (kept as a reply by
  `entry`). A narrowed token passes only if its own checks allow `profile-write`.
- The in-process scenario test now connects signed in (`connectWith`), as the other hosts do.

**User mounts and the vault (#187)** are the owner's profile too, so they take the same check
(`RuntimeCell.#profileWrite`): adding, moving or removing a mount of a storage outside the runtime
(`addProject`, `updateProject`, `removeProject`), and `Vault.put` / `remove`. `withCaller` binds a
command's `scope.runtime` project methods to its caller (`CallerOptions`), and the S3 commands pass
`{ caller }` to the vault. A mount on the runtime's own database (`sqlite`) stays an editor's. The
tests that mount user storages now run their commands through the edge, signed in as the owner.

## 25. Names: reverse-domain ids, every key under its fragment's id (statewalker-root#757)

**Asked by the human on 2026-12-14:** rename the fragments' keys with a prefix ("system." for
core), after the grilling of statewalker-root#756, recorded as the root ADR
`subjects/platform/adr/2026-12-14-fragment-and-key-naming.md`.

**What changed:**
- **Ids:** `system.files`, `system.explorer`, `system.workbench`, `system.l10n`, `system.s3`;
  `org.statewalker.markdown`, `.image`, `.pdf`, `.portable-text`; the apps
  `org.statewalker.app.files` and `org.statewalker.app.notes`. `org.example.*` is left to tests.
  Folders follow (`fragments/<id>`).
- **Keys:** every command, adapter, view type, setting and text key is `<id>/<local key>`
  (`system.files/save`). The explorer's nine commands that were under `files/` (show-explorer,
  refresh, reveal, properties, …) are now `system.explorer/…`, the fragment declaring them.
  The S3 secret's vault key is `system.s3/<project>.secret-access-key`.
- **`api.ts`** exports `ID` and builds its keys from it; other fragments import `ID as FILES`.
  The explorer exports `TITLE_MENU` and `CONTEXT_MENU` for others' menu items (s3's "+ S3").
- **`src/model/keys.ts`:** `isId`, `splitKey`, `ownsKey`, `toolName` / `commandOfTool`,
  `MAX_TOOL_NAME` (64). `contribute` (`checkKeys`) refuses an ill-formed id, a command or view
  type under another id, an exposed command too long as a tool, and a sidecar declaring
  anything but its host's texts.
- **Tool names** (amends §22): `.` → `_`, `/` → `__` (`system_files__new-file`), accepted by
  MCP, the Anthropic and the OpenAI APIs; the old `files_new-file` let a `.` through.
- **Sidecars:** `<host>.l10n-<locale>`, and a multi-locale `<host>.l10n`
  (`defineSidecar({ of, locales })`). Bundles carry a `rank`: single-locale sidecar, then
  multi-locale, then the host's own, then packs; the registry refuses a second sidecar of one
  kind for a host's locale.
- **#184:** `@statewalker/webrun-files-mem` is a declared devDependency.

**Tests:** `test/naming.test.ts` (ids, keys, tool names, refusals, folder = id = `api.ts`'s `ID`),
`test/sidecars.test.ts` (multi-locale, precedence, refusals); every host passes.

**Not renamed, left for follow-ups:** core.sdk's own vocabulary (`runtime/*` tokens, the view
tokens `editor`, `html`, `thumb`, `meta`), the menu bars (`file`, `edit`, `view`, `settings`,
`toolbar`), settings group ids (a dot hierarchy: prefixing needs a parent field), and client
component names (`CodeEditor`).

## 26. The split's first step: no import cycles (statewalker-root#759, S0a)

**Asked by the human on 2026-12-14:** start the module split. Packages cannot import each other in
a cycle, so before any module leaves this folder:
- **The model imports only itself.** The types it named from elsewhere moved into it, and their
  old modules re-export them, so no other import changed: `src/model/a2ui.ts` (A2UI message and
  component types; builders stay in `src/a2ui/messages.ts`), `src/model/views.ts` (`View`,
  `ViewRef`, `ViewType`, `ActionContext`; the hub stays in `src/views/runtime-views.ts`),
  `src/model/storage.ts` (`Kv`, `FilesSpec`, `S3Connection`).
- **l10n is the lower layer.** The language picker (View > Display Language…, its dialog and
  badge icons) moved from `system.l10n` to `system.workbench`, as
  `system.workbench/set-language`; the `L10n` adapter gained `canonical(tag)` and
  `languageName(tag)` for it. `system.l10n` now imports no other fragment.
- **Tests:** `test/architecture.test.ts` checks both (`src/model` imports only itself; fragments'
  imports form no cycle).

## 27. In the pnpm workspace (statewalker-root#759, S0b)

**Decided by the human on 2026-12-14:** the app joins the pnpm workspace (#712, question 2), so
each module can move to a package in a pull request of its own.
- `@statewalker/platform-model.app`; `package-lock.json` gone, the root `pnpm-lock.yaml` holds it.
- Every dependency through the root catalog. The ones it runs at other versions than the rest of
  the repository sit in the named catalog `platform`: `@statewalker/cellb` 0.26 (apps/notes is on
  0.21), `@statewalker/webrun-biscuit` 0.3, `@types/node` 24, and Biome 2.6.11 (its suppressions
  name 2.6 rules; the root is on 2.5). Its other new dependencies joined the default catalog.
- Nine dependencies now resolve the versions the rest of the repository already locks, a patch or
  minor below what npm had installed here: `@aws-sdk/client-s3` 3.1186.0, `@codemirror/commands`
  6.11.1, `@codemirror/lang-markdown` 6.5.2, `@codemirror/view` 6.43.15, `@types/react` 19.3.0,
  `dockview-react` 8.9.1, `lucide-react` 1.78.0, `tailwind-merge` 3.7.1, `vitest` 5.0.3. Every
  test and the four hosts pass on them; the repository's lockfile updates move them all together.
- Biome detected React from `package.json`'s version, which `catalog:` hides: the React domain is
  now on in `biome.json` explicitly, or its hook suppressions read as unused.
- pnpm runs no postinstall for `workerd`, so `workerd/bin/workerd` stays the package's Node
  wrapper, which spawns the real server. `scripts/run.ts` stopped only the wrapper, so a "restart"
  left the old server answering (step 9's wake count stayed 1) and a failed run left it behind. It
  now starts workerd in a process group of its own, stops the group (also when start-up gives up)
  and waits until the port no longer answers.
- CI: the shared `ci` job builds, typechecks and tests it with every package; the `platform-model`
  job keeps its Biome check and the four hosts, on pnpm.

## 28. The first package: `@statewalker/access.core` (statewalker-root#759, S1)

**Names decided by the human on 2026-12-14** (#712, questions 1 and 6): the inventory's proposals
(`access.core`, `kernel.core`, `ui.view.shadcn` adopted, `a2ui.core`, `runtime-storage.core`,
`vault.core`, `app-runtime.core`).
- `src/auth/auth.ts` is now `packages/access.core` (`src/index.ts`, unchanged but its header),
  private at 0.0.0 until its first release is decided. Its own tests (`tests/access.test.ts`):
  tokens and expiry, bearer, the owner's and the access list's levels, attenuation, a later block
  that cannot grant, revocation of a token and of those narrowed from it, profile writes.
  `test/auth.test.ts` stays here: it drives the edge end to end.
- The app imports it as `@statewalker/access.core` (`workspace:^`) and runs its `dist/`: build the
  app's packages first (`pnpm --filter "@statewalker/platform-model.app^..." run build`); the
  `platform-model` CI job does, the shared `ci` job builds every package before its tests.

## 29. Library names family first: `core.access` (statewalker-root#712)

**Decided by the human on 2026-12-14**, recorded in the root ADR `library-package-families`: the
platform's libraries are `@statewalker/core.{domain}[.{aspect}]`, aspects none, `view`,
`view-react`, `view-shadcn`, `browser`, `node`, `workerd`. §28's `access.core` is now
`packages/core.access` (`@statewalker/core.sdk/access`); the split's names become `core.sdk`,
`core.ui.view-shadcn`, `core.a2ui`, `core.runtime-storage`, `core.vault`, `core.host`.
The old kernel stays `kernel-legacy.core` until it is retired (#760): published and retired names
are not renamed.

## 30. The model as a package: `@statewalker/core.sdk` (statewalker-root#759, S2)

- `src/model/` is now `packages/core.sdk` (`src/*.ts` unchanged but their relative imports,
  `.ts` → `.js`), private at 0.0.0. Its main entry re-exports every module but `views.ts`, which is
  the entry `@statewalker/core.sdk/views`: its `View` (a view object) and the tokens' `View` (an
  adapter that opens) share a name. `test/model.test.ts` moved with it (`tests/model.test.ts`).
- Every import of `src/model/*.ts` here is now `@statewalker/core.sdk` (or `/views` from
  `src/views/runtime-views.ts`), run from its `dist/` like `core.access`.
- `test/architecture.test.ts`: "src/model imports only itself" becomes the package's own
  `tests/boundaries.test.ts` (its modules and declared dependencies only), and the api.ts rule
  now reads `@statewalker/core.sdk` imports by name: an `api.ts` takes only what `tokens.ts`
  and `json-schema.ts` export, as when they were `src/model/` files.

## 31. The page on `@statewalker/ui.view.shadcn` (statewalker-root#759, S3)

**Decided by the human on 2026-12-14** (#759): the page adopts the published package's
components (Radix, shadcn's compound API) and drops its own `web/ui/` copies (§ "shadcn/ui is
copied, not installed" no longer holds); the package keeps its name for this release.
- The package gains `Badge` and `Icon`/`fileIconName`/`setAssetBase` (from `web/ui/`), a minor
  release through changesets. Button, Card, Input, Textarea, Label, Separator and `cn` are the
  package's own.
- `web/menu.tsx` and `web/dialog.tsx` keep the page's two small call shapes
  (`Menu({ at, items, onClose })`, `Dialog({ title, description, footer, onEscape })`) over the
  package's DropdownMenu and Dialog: a menu opens at a point through a zero-size anchor, not
  modal; a dialog ignores clicks outside (it waits for an answer) and focuses its first input or
  `data-first` button (none when it interrupts). The Dialog now also shows Radix's close button (= Escape).
- `web/styles.css` imports `@statewalker/ui.view.shadcn/styles`, so Tailwind finds the
  package's classes.

## 32. A2UI as a package: `@statewalker/core.a2ui` (statewalker-root#759, S4)

- `src/a2ui/{messages,views,client}.ts` are now `packages/core.a2ui` (one entry, private at
  0.0.0, depending on `@statewalker/core.sdk` only; `views.ts` takes `ViewRef` from
  `@statewalker/core.sdk/views` instead of `src/views/runtime-views.ts`). Its
  `tests/boundaries.test.ts` holds it to its own modules and declared packages.
- `src/a2ui/code-editor.ts` stays: it is CodeMirror for the files and markdown fragments' client
  halves (browser, DOM), copied from `file-editor.view.react`, not A2UI. It moves with those
  fragments (S10) or into an editor package.
- An `api.ts` may import any of `@statewalker/core.a2ui`, as it could import any of `src/a2ui/`.

## 33. Storage and vault as packages (statewalker-root#759, S5)

- `src/vault/vault-client.ts` is `packages/core.vault` (`@statewalker/core.vault`, no
  dependencies); `src/storage/{files-backends,kv,page-files}.ts` are `packages/core.runtime-storage`
  (`@statewalker/core.runtime-storage`: core.sdk, core.vault, db-sqlite-do and the webrun-files
  family). Both private at 0.0.0, each with a `tests/boundaries.test.ts`.
- `src/storage/s3/` (the s3 backend and the DOMParser the AWS SDK needs in a Worker) stays: it
  moves with the `system.s3` fragment (S10).
- The api.ts rule's type-only allowance for `src/storage/files-backends.ts` is now a test of its
  own: an `api.ts` imports `@statewalker/core.runtime-storage` with `import type` only.

## 34. The views layer as packages: `@statewalker/webrun-views` (statewalker-root#806, S6)

- `src/views/shared-views/` and `web/shared-views-react/` (the copies of §13) are gone: the app
  imports `@statewalker/webrun-views` and `@statewalker/webrun-views-react` from npm.
- `src/views/runtime-views.ts` is webrun-views' declarative module (`DeclarativeViews`) with the
  runtime's `CommandScope` as its context. What stays here: actions get it as `scope`, their
  caller the connection's token; read-only users; `connections`, `update`, `list`; dotted
  component ids rewritten; `socketPort`. Two fixes come with the module: typing not yet saved
  survives any action's reload, and a draft restored after a sleep is autosaved.
- `@statewalker/core.sdk`'s A2UI and view types are webrun-views' (`ViewType` is
  `DeclarativeType<CommandScope>` with `scope` for `context`); `@statewalker/core.a2ui`'s
  builders are webrun-views' `ui` (button labels are now `<id>Label`).
- The page: webrun-views-react draws Text, Column, Row, Card, Divider and Image with shadcn/ui;
  `web/components.tsx` keeps its Button and TextField and the app's types. `web/styles.css`
  scans the package's sources and drops the copy's `sw-*` rules.

## 35. Client attach: the page's own Workspace, events over a WebSocket (statewalker-root#739)

**Asked by statewalker-root#739** (spec #732, read against ADR prototype-is-the-platform): a client
attaches to an app runtime, receives a snapshot, builds its own Workspace with the same tokens,
adapters local or proxied over the runtime's commands, and hears events over a WebSocket.

**What is built:**
- **`attach`** (a public runtime method, read access): the `AttachSnapshot`, JSON all through:
  the runtime's id, its projects (its own and the user's mounts), the registry's providers and
  commands as data (`snapshotOf`, `Registry.providers()`), and the client halves (what
  `clientModules` gave). The page boots with it instead of `clientModules`.
- **`attachWorkspace(snapshot, link, halves)`** (`@statewalker/core.sdk`, `client.ts`): a
  `Workspace` over a registry of its own, with the runtime's `Content` over the content route and
  each client half's adapters. A client module may now export `contributes(link)` beside
  `activate` (`@statewalker/core.a2ui`'s `ClientModule`); it gives adapters only (commands, views
  and menus live in the runtime), and `proxyCommand(link, token)` makes a command a typed
  function. Markdown's client half provides `Outline` over the new read command `OutlineOf`,
  memoized per resource.
- **Events:** `/ws/events/<name>` (read access, on every host: the edge, the Worker's Durable
  Object, the in-process host, the dev server, the tab's CellB relay). The runtime sends each
  `resource-changed` of its workspace as a JSON frame (`RuntimeEvent`); `attached.apply(event)`
  calls the client workspace's `changed(uri)`, so its memos recompute and its listeners hear.
- Tests: `packages/core.sdk/tests/client.test.ts`; `test/attach.test.ts` (a live runtime
  through the edge: the snapshot, the proxied `Outline`, another client's write as an event, read
  access, a sleep); scenario step 10b on the four hosts; the browser run's step 24 (the notes app
  in two tabs of one server runtime: tab one writes, tab two's outline follows).

**Decisions:**
- **A separate events connection, not frames on the view hub's.** The hub's socket speaks
  webrun-views' protocol; an attached client that draws no surfaces (a tool, a test) needs only
  events. One more socket per page.
- **No adapter is called over the edge.** A proxied adapter runs a command (a declared, authorized
  entry), never an adapter method by name: §20's closed edge holds.
- **The snapshot is data for now.** The client uses its projects and client halves; the providers
  and commands it lists are for what the client may show or check (Open With, a missing command),
  not used yet.

**Not here:** `app-shell.*` and `installClient` (the old line's boot) are not touched; their
deletion is #760's (the package inventory's R6, R8). Hibernatable event sockets, and events other
than `resource-changed` (a fragment installed, a project mounted), come when a client needs them.

## 36. Lifecycle operations (statewalker-root#741)

**Asked by the ticket** (spec root#732): install and remove features and fragments, accept an
application upgrade, remove an app runtime with a window to restore it, export and import. Built
here, not in kernel-legacy.core, by ADR prototype-is-the-platform; tests in
`test/lifecycle.test.ts`, and scenario step 17 on every host.

- **Features** (`@statewalker/core.sdk` catalog): `{ id, version, includes, settings }`, plain
  data like applications; an application lists `features` beside `fragments`. The overlay keeps
  its flat shape, `{ add, exclude }`, now of fragment *or* feature ids. Resolving flattens the
  application, its features and the overlay, skipping what is excluded, so excluding a feature
  drops only what nothing else includes. A feature's setting defaults rank below the
  application's (`from: "feature"`).
- **Required by.** A fragment whose `requires` names a token nothing included provides brings in
  the catalog fragment that contributes it (read with `providedIds`, without running it). These
  are derived, never stored: `describe().required` lists them with who requires them, they go
  when nothing does, and removing one still required is refused (`Fragment "x" is required by
  "y"`). Installing a required fragment makes it the user's own. Excluding a fragment's only
  provider gives the same refusal, so the earlier "nothing in this runtime provides" message now
  comes only when no catalog fragment provides the token.
- **Upgrades.** A catalog may hold several versions of an application (`releases`); the
  configuration keeps its version, `describe().upgrade` offers the newest, and `upgrade` moves to
  it over the same overlay: a new baseline feature comes in unless excluded (removing one ahead
  of the upgrade excludes it). The refresh is the same as any change of fragments (`#commit`:
  assemble, save, reload the open views); there are no snapshots here to refresh (§3).
- **Removal.** `removeRuntime` and `restoreRuntime` are the owner's only (an admin by `share` gets
  403). A removed runtime answers 404 to every call and connection but the owner's restore. The
  window is 30 days, or less by the host's `RUNTIME_REMOVAL_DAYS`. The runtime sets its Durable
  Object's alarm (`ctx.storage.setAlarm`; the in-process host keeps it, `alarms()` and
  `runAlarms()`); the alarm purges every fragment instance the runtime ever called (recorded in
  its kv, `instances`) and then its own storage, dropping their tables, so the id is free again (on a supervised host, for the same owner only, once it had an archive installed).
- **Export and import.** `exportRuntime` gives `{ formatVersion, application, overlay, projects,
  settings: { workspace, project } }`: no owner, members, revocations or removal. With `{ data:
  true }` it adds what each fragment instance's server `export({ projects })` gives; the files
  fragment exports the files of the projects it stores (the `sqlite` ones) as base64 by path.
  `importRuntime({ id, owner, bundle })` creates the runtime from it, then calls each instance's
  `import(data, { projects })`. Both refuse, in the settings and the project declarations, a
  field or setting named like a secret (`secret`, `password`, `token`, `<fragment>/apiKey`, …)
  that holds anything but `vault:` references; the instances' data is theirs and not checked
  (a project named `secrets` is only a name). The bundle is JSON.
- **Stored format.** The configuration carries `formatVersion: 1`; a document without one (this
  prototype's earlier ones) migrates on its first read after a wake, unknown fields kept, and one
  newer than the platform's is refused. The export bundle uses the same rule.

Not done: the open view connections of a removed runtime stay until they close (new ones are
refused).

## 37. Typed views of a resource (statewalker-root#705)

**Asked by the ticket** (map root#699, a Wayfinder prototype): how a resource exposes typed views
of its file. One TypeScript file as text, a syntax tree, JavaScript, minified JavaScript and
Markdown; one PNG as a smaller JPEG and as metadata JSON. ADR porcelain-layer had settled the
address (`resource+<view>://…?params`, `resource.view(name, params)`, the provider by priority, no
view adapters); this round answers the rest. Tests: `packages/core.sdk/tests/resource-views.test.ts`
(the rules) and `test/resource-views.test.ts` (the examples, through a runtime).

- **Sync and async.** The lookup stays synchronous (a provider's `create`); `open(params,
  context)` is async and resolves to a cloneable value, a `Rendition` `{ mime, body }` where the
  body is a string, bytes or JSON. It crosses the runtime's boundary (`open` on the JSON API) as
  it is, so an in-process object (a Lezer `Tree`) cannot be a view: the syntax tree is JSON
  (`{ type, from, to, children }`). No streams: the byte stream stays the files fragment's
  (`FilesApi.read`); a view's result is derived, sized by its params, and cached whole.
- **Chains.** A view opens the views it is made from through its `ViewContext`
  (`context.open(Text)`), never the files directly: text -> ast -> javascript, minified,
  markdown. Each link is picked by priority on its own, so a better `ast` provider (a real
  compiler) replaces the link for every chain. The context carries the chain: a view met twice
  is an error naming the cycle, never a hang. `ResourceView.open` now passes over a declining
  provider to the next one (it took the best, then looked it up again by id).
- **Caching.** Opt-in, `provide(…, { cache: true })`: one result per (provider, view, params,
  resource version, registry revision), the promise shared while in flight, a failure dropped, a
  result computed across a write kept for the old version only. Not the default: the markdown
  `html` view depends on a setting (its theme), which the key does not see. Installing or
  removing a fragment invalidates (the revision). Invalidation is `resource.changed()`, so the
  open point "changes from outside the runtime" below holds for views too.
- **Fragments.** `provide(token, { level, mime, extensions, priority, view, cache, needs,
  create })`; `requires` may name a view token (some provider of that view must be there, which
  core.sdk checked as an adapter id before). Two tokens per view stay (the adapter's id, for
  removal and Open With; the view's name, for the URI).
- **Editors pick views.** A provider may declare `needs: [Text]`: it is offered only for
  resources that have those views, whatever their MIME type. Not yet applied to the text editor
  (it still takes every file, last): that changes Open With for binaries, a decision for the
  ticket. The workbench opens a view URI as it opens a file (`OpenResource { uri:
  "resource+minified://…" }`): a read-only rendition viewer, `editor:<view uri>`, reloaded when
  its file changes; `ViewsOf { uri }` lists what "Open as…" offers.
- **The examples.** `org.statewalker.javascript` (views only): Lezer's grammar in its TypeScript
  dialect, a prototype type stripper that refuses by name what needs code emitted (enums,
  namespaces, parameter properties, decorators). The image fragment decodes real PNGs (8-bit,
  non-interlaced) with `DecompressionStream`, scales by box averages and encodes with jpeg-js;
  the scenario's text stand-ins keep their description. jpeg-js calls `Buffer` when bundled as
  CommonJS, so on the browser host the JPEG path needs a codec of the page's (`OffscreenCanvas`)
  at a higher priority.

## 38. Runtime URLs, discovery and peers (statewalker-root#834)

**Asked by the ticket** (statewalker/statewalker-platform#312, building the decision of
statewalker-root#834): one URL space per runtime, commands over plain HTTP, the forwarded fetch to
server halves (#813), discovery, and peers as a fragment. It updates N2 (§22: MCP) and N3 (the
peers glue). Tests: `test/edge.test.ts`, `http.test.ts`, `forward.test.ts`, `discovery.test.ts`,
`peers.test.ts`, and `packages/core.host/tests/edge/edge.test.ts`.

- **One prefix.** Everything of runtime `<user>/<name>` is under `/runtimes/<user>/<name>/`:
  `api/<method>` (`{ args }`, the runtime named by the path), `content?uri=`, `attach`,
  `ws/runtime|events|storage`, `mcp` (N2's server, unchanged but for its address), and the routes
  below. The edge resolves a request to its route, then checks the token once for all of them,
  the same on every host, and the runtime's `entry` and `admit` decide with the authorizer and
  the path rules, as before. `core.host` gives the paths (`runtimePrefix`,
  `connectionPath`, `apiPath(kind, method, runtime)`, `contentPath`), and the page, the browser
  host, devkit's `servePage` and the scripts use them. The old routes answer as aliases for one
  release.
- **Commands over HTTP.** `expose: ["http"]` serves a command at `POST <prefix>/commands/<id>`, its
  arguments the body, the reply `{ value }`. A token may declare `http: { method, path }`
  (`notes/:name`); the command is then also served at `<prefix>/http/<fragment>/<path>`, its
  arguments the path's parameters over the query's and the body's, the reply the value itself.
  Declaring a route exposes the command to `http`. Both go through `entry` as `run` does: the
  command's class and `exposed($c, "http")` facts, the path rules on its arguments, the reply
  redacted; a schema failure is a 400.
- **The forwarded fetch (#813).** A server half's `fetch(ctx, request)` answers
  `<prefix>/fragments/<id>/<path>`. The request arrives as data (method, path, query, headers,
  body), without `Authorization` or `Cookie`; the runtime authorizes operation `fetch` (read for
  GET and HEAD, write otherwise) and calls the instance with the caller's envelope.
- **Discovery.** `<prefix>/.well-known/openapi.json` lists what the caller may call there: the
  runtime asks the authorizer about each route with the caller's token (no audit line), so a
  viewer's document has no writes and a narrowed token's has only what it narrows to.
  `/.well-known/host.json` gives the host's routes, how to sign in, and the caller when the token
  is valid.
- **Peers (N3).** `system.peers` is a fragment, with its `./mesh` as its library (its
  `./host`). A runtime is there for a peer only when it has the fragment and the list its instance keeps
  (changed only by its admin commands) admits the peer (`runtime/peers`, the `Peers` adapter); otherwise a peer's
  request is a 404, before authorization. The owner's grant, narrowed to the peer, is still what
  the authorizer checks. Over a peer only a runtime's HTTP routes cross:
  `/peers/<peerId>/runtimes/<user>/<name>/…` on the calling side, never a WebSocket, the sign-in,
  a debug route or an old alias.

## Open, not answered here


- **Identity and access** (root#704): no principal reaches a handle yet. The obvious place is the
  envelope `serveFragment` already carries, checked by providers' `create` (decline = invisible).
- **Server halves that need a secret** (S3 keys): answered in §17 for a person with a page
  (the page unseals for the runtime on request). Still open: a runtime working with no page of
  its user connected (a scheduled job, an agent alone), which needs a delivery that outlives the
  page (platform#103/#111's encrypted delivery).
- **Dialogs across a sleep**: a pending dialog and the clipboard live in the runtime's memory
  (§14); a runtime put to sleep forgets them, and the waiting command with them.
- **Changes from outside the runtime** (another runtime, a peer, a sync, an editor on the mounted
  folder): `changed()` is local, so `files/content` serves its memoized text until the resource
  changes through the runtime or the runtime sleeps. Mounted folders make this concrete: a
  watcher (or a version from `stats().lastModified`) belongs to the files fragment.
- **Hibernatable view connections**: a watched runtime stays in memory (§11). With
  `ctx.acceptWebSocket`, it could sleep between frames and restore its hub on the next one.
- **Per-connection UI state** (selection, open folders): everything on a view object is shared
  (§11). The ADRs name subscribers, not who owns which part of an object.
- **The view-object profile's checks**: versioned fields, `base` and the stale check, access per
  subscriber. They were dropped from the copy (§11), and nothing here needed them yet.
- **Natures, builders, history** as project-level providers.
- **The cost of a real FilesApi across a Durable Object boundary** (§10): seven calls for a first
  read. Either the files fragment keeps a whole-file shortcut for small files beside the RPC
  protocol, or webrun-files-rpc answers small reads in its open call.
- **Enforcing the import rule in a monorepo**: here a test reads the imports
  (`test/architecture.test.ts`). As packages, `exports: { "./api": … }` makes the rule structural.
