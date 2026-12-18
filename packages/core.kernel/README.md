# @statewalker/core.kernel

The platform's model: the fragment format and its checks, typed tokens and keys, the registry of contributions, the workspace of projects and resources, the catalog and the app runtime's API. It imports nothing of the runtime, the hosts or React.

## Provides

- `.`: the fragment format (`defineFragment`, `defineSidecar`, `defineServer`, `command`, `provide`, `menu`, `setting`, `settingsGroup`, `messages`, `viewType`) and its checks (`checkKeys`, `checkRequires`, `providedIds`); a server half's `fetch` (`ServerFetch`, `ForwardedRequest`, `ForwardedResponse`), which the requests to `/runtimes/<user>/<name>/fragments/<id>/<path>` reach; a server half's context (`ServerContext`: its `kv`, `storage` (`SqlStorage`: the SQLite database of the calling fragment's own instance, its Durable Object's on every host, never another instance's, for tables of the fragment's own beside the instance's `kv` table, which it must not touch: name them apart, as indexer-sqlite's `idx_*` and `__indexer_manifest`; they survive the instance's sleep and its purge drops them, statewalker-root#862), `files(spec)`, `access`, `alarm`, the instance's one alarm, which calls its server method `alarm` (`ALARM`) when it comes, `emit(event)`, an event to its app runtime that the fragment's runtime half hears through `f.on(listener)`, and `watch(spec, onChange)`, the host's watcher of a storage, undefined where the host has none; and the host bindings the fragment declares in `bindings`, each under its own name: `bindings: { loader: true }` gives `ctx.loader`, the host's Worker Loader (`WorkerLoader`, `WorkerCode`), undefined where the host has none; `bindingsOf(fragment, host)` is what a host's cell adds to the context, so a binding reaches only the fragments that declare it. Workflows (statewalker-root#843) will be declared the same way, `bindings: { workflows: [{ name, class }] }` as `ctx.workflows.<name>`). For one release the old names still read: `ProjectDeclaration` (a `MountDeclaration`), a Workspace's `projects` option (its mounts), `project://<mount>` with no project of that name (the mount), and `RuntimeApi.addProject`/`updateProject`/`removeProject` (the mount methods). `Registry.fragments()` lists the fragments contributed (those that contribute nothing too). `RuntimeApi.proposeInstall(ids, { reason })` asks the owner to install fragments the runtime lacks (`InstallProposal`); it installs nothing. `RuntimeApi.member(user)` is a member's principal now, without their call (a view of theirs loading): their level from the owner and the access list, a team's grant counted by the teams their latest token named, and `Access.ofMember(user)` their path rules (statewalker/statewalker-root#787).
- `.`: typed tokens (`commandToken`, `adapterToken`, `viewToken`; a command token's `http: { method, path }` is the route it answers at, `HttpRoute`) and keys (`splitKey`, `ownsKey`, `toolName`, `commandOfTool`, `isHttpPath`, `matchHttpPath`).
- `.`: the `Registry` of contributions, the `Workspace` with its `Mount` (where a storage attaches: `MountDeclaration`, `mount://<name>`), its `Project` (a folder with `.project/manifest.json` or a declared one, `project://<name>`, kept by `setProjects` from what the files fragment finds; `ProjectManifest`, `DeclaredProject`, `ProjectData`, the `Projects` adapter), `Resource` (its `mount`, its `project`) and `ResourceView`, URIs (`parseUri`, `parentUri`, `childUri`, `mimeOfName`), JSON Schema `validate`, `toBase64` / `fromBase64`.
- `.`: the catalog (`newCatalog`, `applicationOf`, `compareVersions`; an application's hosting needs, `Application.hosting`: `crossOriginIsolated`, which every host serving its page meets, `hostingOf(catalog)` the union a host serves and `hostingHeaders(hosting, "page" | "frame")` the headers, COOP and COEP on the page, COEP and CORP on a frame it embeds, statewalker/statewalker-root#859) and the app runtime's API tokens (`Settings`, `Vault`, `Content`, `Views`, `Access` (its `run`: a command run in process for a caller through `withCaller` passes the runtime entry's checks, statewalker-platform#345; its `covers(from, to)`: whether whoever may read under `to` may read `from` too, statewalker/statewalker-root#859), `PageFiles`, and `Peers`, which a fragment provides: the peers that may reach the runtime).
- `.`: a client's attach to an app runtime: `attachWorkspace(snapshot, link, halves)`, `snapshotOf` (the runtime's side), `proxyCommand`, `isRuntimeEvent`.
- `./views`: the view object types `View`, `ViewType`, `ActionContext`, `ViewRef`. It is its own entry because its `View` (a view object) is not the main entry's `View` (an adapter that opens).
- `./a2ui`: how a fragment describes its views. The A2UI messages its surfaces are built with (`text`, `row`, `column`, `divider`, `list`, `field`, `button`, `image`, `act`, `bind`) over webrun-views' `ui`, their types (`Component`, `Binding`, `Bound`, `A2uiMessage`, `ActionMessage`), and the shared views: `Editor` (the view every editing fragment provides), `editorRef`, `editorHead`, `watchesOwn`. It renders nothing.
- `./client`: the contract of a fragment's client half: `ClientModule`, `ClientRenderer` (components, surfaces, page items), `ClientContext` and `InstanceContext` (what the page gives it: `run`, resources' bytes, and `narrow`, a `NarrowedLink` under the page's token narrowed by a Biscuit block), `ClientElement`, `SurfaceInfo`, `PageItem`, `PageTranslate`, and `draftText` (a text bound to a view object's draft field).

`./a2ui` and `./client` were the package `core.a2ui` until statewalker/statewalker-root#851: every one of its users also used the kernel, and the client half's `ClientContext` extends the kernel's `RuntimeLink`.

## Requires

- `@statewalker/webrun-files` (the `FilesApi` type behind projects' storage).
- `@statewalker/webrun-views` (the declarative view types `./views` builds on, and the `ui` builders behind `./a2ui`).
- Any JavaScript runtime: no host API.

## Use

```ts
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import type { View, ViewType } from "@statewalker/core.kernel/views";
import { button, column, text } from "@statewalker/core.kernel/a2ui";
import type { ClientRenderer } from "@statewalker/core.kernel/client";
```

A fragment declares its tokens in its `api.ts` and its contributions with `defineFragment`; its `views.ts` returns components built with `./a2ui`, and its client half exports `activate(renderer: ClientRenderer)` (`./client`). A client attaches with `attachWorkspace`: its own `Workspace` from the runtime's `AttachSnapshot`, the same tokens, adapters from the fragments' client halves (local, or over the runtime's commands with `proxyCommand`), and `apply(event)` for each `RuntimeEvent` the runtime pushes.

## Test

`tests/model.test.ts` (adapter lookup, memo, URI forms), `tests/resource-views.test.ts` (view providers, chains, caching), `tests/client.test.ts` (snapshots and attach), `tests/keys.test.ts`, `tests/mime.test.ts`, `tests/hosting.test.ts` (hosting needs and their headers), `tests/a2ui-entries.test.ts` (what `./a2ui` and `./client` offer), and `tests/boundaries.test.ts` (it imports only its declared dependencies). `pnpm test`.
