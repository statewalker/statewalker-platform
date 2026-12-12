# Notes: what this prototype consolidates, and what it found

2026-12-12. Every result below was run on three hosts, from the same files: Node in process,
workerd 1.20261210.1, and CellB 0.26.0 on Node 24.21 (`node run.mjs …`, all steps pass).
Sources are cited as `<repository> <path>`; "platform" is statewalker-platform at `af4ca4a`
(main, 2026-12-12), "root" is statewalker-root.

## Size

| Today (TypeScript, tests excluded) | Lines | Here (JS) | Lines |
|---|---|---|---|
| platform `packages/workspace.core/src` | 2876 | `src/adapters.js` + `src/workspace.js` | 259 |
| platform `packages/kernel.core/src` (app runtime, worker, runtime configuration, settings: 1683 of it) | 5208 | `src/runtime.js` + `src/fragment.js` + `src/worker.js` | 321 |
| platform `fragments/system.profile/src` + `fragments/system.settings/src` | 2882 | `src/profile.js` + `src/vault-client.js` | 112 |
| platform `packages/files.core/src` | 1329 | `app/files.js` | 44 |

Not like for like: the real code has versions, validation, migrations, archives, consent,
passkeys and views that this prototype drops (each listed below). The comparison shows where the
weight is, not a target.

## 1. One adapter model (`src/adapters.js`)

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
  separately built bundles and RPC, needs no token object to export, and can be stored as data.
  TypeScript gets types from one declaration-merged map (`interface Adapters { "files/content":
  FileContent }`, `get<K extends keyof Adapters>(id: K): Adapters[K]`): not written here (JS),
  but nothing in the model needs more.
- **Provider = data + one function:** `{ id, level, source, priority, mime, view, create(handle) }`.
  The condition is declared (`mime: ["image/*"]`), so it can be listed, stored and shown.
  `create` may return `undefined` to decline.
- **Lookup is synchronous**, best priority first, then the parent handle (resource → project →
  workspace). Cached per handle until the registry's revision changes (from workspace.core).
- **Remote or slow work is the adapter's business**: its methods are async. That is what makes
  sync lookup and lazy fragments compatible: an adapter is a plain object; the fragment instance
  is reached only when a method calls `f.call(…)`.
- `list()` answers "what does this handle offer" (Open with…, agents) from the same data.

**Dropped:** class keys and self-construction (`new Token(handle)`); handle-local `setAdapter`;
adapter `close()`; `newAdapter`'s mutation of the context object. The settings scopes
(workspace.core had none, the consolidation note wanted the parent walk for them) come out of
the parent walk plus one project-level provider.

## 2. Workspace / Project / Resource and views (`src/workspace.js`)

**Sources:** platform `packages/workspace.core/src/public/types/{workspace,project,resource}.ts`;
URI forms from root#703 Q8 and Q12; version-keyed caches from root#702; views as "an address
for one adapter" from `porcelain-runtime-consolidation.md` §1; the views asked for in root#705.

**Changed against workspace.core:**
- The workspace holds **no `FilesApi`**. Files are adapters (`files/content`, `files/folder`)
  contributed by the files fragment, like any other representation. The handles know nothing
  about storage, Durable Objects or Workers.
- **URIs:** `workspace://alice/notes`, `project://notes`, `resource://notes/readme.md`,
  `resource+thumb://notes/photo.png?w=256`. `resolve(uri)` returns the handle or the view.
- **A view is not a level**: `ResourceView.open()` finds the best provider declaring `view: "<name>"`
  for the resource and calls its `open(params)`.
- **Invalidation:** `resource.changed()` bumps a version; `resource.memo(key, fn)` recomputes when
  the version moved. The files adapter calls `changed()` after a write, so `markdown/html`,
  `markdown/outline` and `image/meta` recompute without knowing about each other (scenario step 2).
- Projects are declared names in the runtime configuration (root#703 Q7, without the `.project/`
  record or natures yet).

**Dropped for now:** natures, `ProjectBuilder`, `ProjectWatcher`, the VCS adapters
(platform `packages/workspace.core/src/public/builders/`, `packages-attic/workspace-vcs.core`).
They fit as project-level providers with a `nature` condition next to `mime`; not tested here.

## 3. Fragments and the app runtime (`src/fragment.js`, `src/runtime.js`, `src/worker.js`)

**Sources:** platform `packages/kernel.core/src/app-runtime-object.ts` (`AppRuntime`,
`FragmentContext`, stand-ins), `worker.ts` (`serveFragment`, envelopes, instance names
`<runtime>/<fragment>`), `runtime-configuration.ts` (application ref + overlay + resolved);
ADRs `2026-11-17-fragments-with-wrangler-server-halves`, `2026-11-18-fragment-manifest-and-extension-points`;
root `research/do-active-runtime-prototypes.md` (lazy proxies, adapters run in the runtime);
platform.md's `AppFragment` class.

**A fragment is one plain object** (`app/markdown.js`):
`{ id, version, settings, server: { method(ctx, …) }, adapters: [{ id, level, mime, view, create(handle, f) }] }`.
- `server` runs in the fragment instance, one Durable Object per (app runtime, fragment), over its
  own kv. `adapters` run in the app runtime's process.
- `f.call(method, …args)` is the only way from an adapter to its instance (cloneable values).
  `f.setting(handle, key)` reads `<fragment-id>/<key>` through the scope chain.
- **Cross-fragment work stays in the runtime process**: `markdown/html` reads `files/content`
  in process; the markdown instance is never involved (scenario step 9: after a wake, an html
  view called only the files instance). This confirms do-active-runtime's finding and makes it
  the rule.
- A fragment may have no server half (`app/image.js`).
- **No `AppFragment` class is needed**: inheritance gave nothing that the plain object lacks.
  `defineFragment` is the identity, kept as a hook for types.

**An application is plain data** (`app/catalog.js`): `{ id, version, fragments: [...], branding,
settings }`. The app runtime stores `{ id, owner, application: { id, version }, overlay: { add,
exclude }, projects }`, the same shape as kernel.core's runtime configuration minus `resolved`.
`install` and `remove` edit the overlay and the live registry; data is kept (ADR fragment-lifecycle).

**Simplified, on purpose:**
- **No contribution snapshots, no stand-ins.** Fragment code is bundled with the Worker, so a wake
  re-runs `contribute()` (microseconds) and only touches instances on use. Snapshots
  (kernel.core) matter only when fragment code is loaded from elsewhere (separate Workers, Worker
  Loader); then the same provider data (`id, level, mime, view`) is the snapshot: it is already
  data here.
- **One Worker, one generic `FragmentDO`** for every fragment. do-active-runtime already ran the
  per-fragment-Worker placement (service bindings) on both hosts; it changes how `f.call` is
  routed, not the model.
- **One RPC method per Durable Object**, `call(method, args)`, and one client surface on the runtime:
  `call(uri, adapterId, method, args)`, `open(viewUri)`, `adapters(uri)`, `setting`,
  `setSetting`, `install`, `remove`, `describe`. Commands (root ADR commands-exposures-and-agents)
  would be the same surface named; the prototype does not need a second one.
- No versions resolution, consent, archives, migrations, identity envelope.

## 4. Profile, settings and the vault (`src/profile.js`, `src/vault-client.js`)

**Sources:** platform `fragments/system.profile/src/{index,secrets,key-store}.ts` (device-local
profile and vault), `fragments/system.settings`, workspace.core `Settings`/`Secrets` (clear-text
JSON), kernel.core `AppRuntimeHost.profile.getSetting`, `runtime-settings.ts`; root#703 Q15;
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

## 5. Storage (`src/kv.js`)

One synchronous JSON key-value port over the Durable Object's SQLite (`ctx.storage.sql`, the API
workerd and CellB share) or a Map. It replaces kernel.core `RuntimeStorage`, workspace.core's
json-per-key store and system.profile's Web Storage wrapper for this model.

## 6. Storages: FilesApi backends registered by the host (`src/files-backends.js`, `src/hosts/`)

A project is a declaration, `{ name, files?: { backend, root | handle } }`. The workspace does not
read `files`: only the files fragment does. Its instance opens the FilesApi from the host's backend
registry, and its adapters (`files/content`, `files/folder`) are the only way to reach content. A
command or another fragment's adapter never sees a FilesApi or a path. It resolves a URI and asks
the resource.

| Backend | Host | FilesApi | Run by |
|---|---|---|---|
| `kv` | every host | a small FilesApi over the instance's kv (in `files-backends.js`) | all four runs |
| `node` | CellB on Node, the in-process host | `@statewalker/webrun-files-node` `NodeFilesApi` | `node`, `cellb`, `npm test` |
| `opfs` | CellB in a browser | `@statewalker/webrun-files-browser` over an OPFS directory | `browser` |
| `local` | CellB in a browser | the same, over a folder handle the page picked and stored in IndexedDB | `browser` |

- **Registering is host code, not fragment code.** Each host has an entry module:
  - `src/entry-node.js` (wrangler `main`, CellB on Node, `nodejs_compat`);
  - `src/entry-browser.js` (bundled by cellb's `bundleWorkerForBrowser`);
  - `src/worker.js` (workerd, `kv` only).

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
  - apps/files `fragments/files/client/files.ts` (a storage per mount) and `fragments/s3`.

  Dropped: the mount-table UI, several storages per project, the S3 mount type, and watching.

## 7. Commands and UI as A2UI from the runtime (`src/a2ui.js`, `app/explorer.js`, `web/`)

- **A command is fragment data**, `commands: { "explorer/open": { title, run } }`, registered in
  the same `Registry` as adapters, so removing a fragment takes both. It runs in the app runtime
  with `{ workspace, f, runtime }` and returns JSON: A2UI messages for UI commands.
- **Commands open resources, not files.** `explorer/open { uri }` is
  `workspace.resolve(uri).view("editor").open()`. An **editor is a view**, `resource+editor://…`,
  chosen by MIME type and priority like any adapter:
  - markdown → `markdown/editor` (a text field, Save, the outline);
  - `image/*` → `image/viewer`;
  - anything else → `files/text-editor` at priority −10.

  apps/files' `editors` extension point becomes this view, and needs no point of its own.
- **The UI is sent, not shipped.** The page holds no application code. It asks for
  `explorer/show`, draws the A2UI messages, and sends each Button press back as an A2UI 1.0
  `action` message: `runtime.action(message)` runs the command named by `action.name`, with
  `action.context` as its arguments, and the reply is more messages.
  - Bound values travel in the context: Save's `{ text: { "@path": "/text" } }` carries what the
    user typed.
  - The explorer's list is an A2UI `List` template over the data model, with relative bindings
    per item.
- **The explorer is a fragment of its own** (`org.example.explorer`), with no data and no files.
  It lists through `files/folder`, opens through views and mounts through `runtime.addProject`.
  Taken from apps/files `fragments/files/client/{commands,explorer,state}.ts`. Dropped: the tree,
  selection, clipboard, rename, move, delete, upload and properties.
- **The renderer is 150 lines of plain DOM** (`web/a2ui.js`), for the basic components the
  fragments send. The platform's `fragments/system.a2ui` does what it leaves out: strict
  validation on `@a2ui/web_core`, catalog extensions by `defineComponent`, a policy for agents'
  surfaces, and no remount on update. On the wire the messages are the same, so a fragment's
  surfaces do not depend on which renderer draws them.
- **One page, four hosts.** `?host=server` posts to `/api` on the server that served the page
  (`run.mjs serve node|cellb`). `?host=browser` starts CellB in a Dedicated Worker
  (`web/cellb-host.js`) and posts the same requests to it, so the whole platform runs in the tab.

## 8. A fragment with a client half: PDFs (`app/pdf.js`, `app/pdf.client.js`)

- **The PDF fragment has two halves.**
  - The runtime half contributes the `editor` view for `application/pdf`: a surface whose main
    component, `PdfViewer { uri, name }`, is not in the basic catalog.
  - The client half defines that component for the page.

  The fragment declares `client: { source, components }`. `run.mjs` builds it to
  `build/fragments/<id>.js`, and the page imports every module `runtime.clientModules()` lists,
  before the first surface arrives. Each module's `activate(renderer)` calls
  `renderer.define(name, render)`. This is system.a2ui's `catalog` extension point, without
  `defineComponent`'s declared and validated props.
- **The client half reaches content as the page does: through the runtime, by URI.**
  `PdfViewer` asks for `call(uri, "files/content", "base64")` and hands the bytes to EmbedPDF.
  The surface carries only the URI. `files/content` gained `base64()`: binary content crosses RPC
  and the JSON API as base64. A real API would stream it, or give the page a URL.
- **EmbedPDF** (`@embedpdf/snippet` 2.15.1, MIT) is self-contained ES modules plus PDFium's wasm.
  It is served as published from `build/vendor/embedpdf`, with `wasmUrl` pointing there instead of
  the CDN. It is imported on the first PDF, so pages without PDFs never load it. It brings its own
  toolbar, thumbnails, search, zoom and annotation tools. Annotations are not saved back: the
  viewer edits its in-memory copy.
- **Without the fragment, a PDF still opens**, in `files/text-editor` (priority −10), as for any
  unknown type. Removing the fragment takes away the view, and the page stops loading the client
  half on its next start.
- Open: client halves are trusted page code, with no isolation from the page and its other
  fragments. The renderer redraws a surface on every update, which would remount the viewer. No
  PDF surface updates today, but system.a2ui's renderer keeps component identity, and this one
  would need to.

## Open, not answered here

- **Identity and access** (root#704): no principal reaches a handle yet. The obvious place is the
  envelope `serveFragment` already carries, checked by providers' `create` (decline = invisible).
- **Server halves that need a secret** (S3 keys): with an opaque vault, the client must deliver
  it (platform#103/#111's encrypted delivery). Not run.
- **Changes from outside the runtime** (another runtime, a peer, a sync, an editor on the mounted
  folder): `changed()` is local, so `files/content` serves its memoized text until the resource
  changes through the runtime or the runtime sleeps. Mounted folders make this concrete: a
  watcher (or a version from `stats().lastModified`) belongs to the files fragment.
- **Pushing UI**: a reply updates only the surfaces of the page that asked. Another tab, or a
  change made by an agent, needs a channel from the runtime to the page (SSE or a WebSocket on
  the Worker).
- **Client attach** (root#739): a browser client here is the JSON API; a client-side Workspace
  built from the same provider data is the next prototype.
- **Natures, builders, history** as project-level providers.
- **Typing** the string ids (the declaration-merged map) in the TypeScript port.
