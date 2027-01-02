# The platform's modules

This page is the map of the platform's packages, fragments and applications: what each one is for,
what it provides and requires, and who uses it. Each module's README holds the detail.

"(tests)" marks a user that imports a module only in its tests. Translations are listed apart:
each ships inside its fragment's package.

## 1. How the modules fit

| Layer, top first | Modules | What it holds |
| --- | --- | --- |
| Applications | `apps/`: files, notes, chat, research, assistant, sandbox, peershare, processes, file-sync, code-studio, kitchen-sink, template | each a catalog of fragments, its hosts, a page and tests |
| Features | `system.files`, `system.explorer`, `system.s3`, `system.peers`, `org.statewalker.*` | the fragments applications are made of |
| Core fragments | `system.workbench`, `system.l10n`, `system.help` | in every application with a page |
| Page | `core.shell.browser` (`./connection` and `./vault` without React), `core.ui.view-shadcn` | the React workbench and its components |
| Hosts | `core.host.node`, `core.host.workerd`, `core.host.browser` | one package per kind of host |
| Runtime | `core.host`, `core.host/edge` | the Durable Object classes, RPC, the view hub, and the HTTP and MCP entry |
| Contract | `core.sdk`: `./schema`, `./views`, `./a2ui`, `./client`, `./access`, `./files` | what a fragment is written with, rights, and the storages a host opens |

Beside them, `devkit.app.node` builds, serves and runs applications. It is tooling, never loaded at
run time. `geo.shape-tiles` is code that the fragments for drawings and for map layers share, `geo.tile-archives` code that those for base maps and for map layers do.

An application is a list of fragments (`Application`) in a catalog, with its brand, setting
defaults and initial layout (the views its page opens, `LayoutView`). A host (`core.host.node` in a
process, `core.host.workerd` on workerd, Cloudflare and CellB on Node, `core.host.browser` in the
page's worker) runs the app runtime's cells
(`core.host`) behind the edge (`core.host/edge`), which checks tokens
(`core.sdk/access/tokens`). Each
fragment declares its contributions with `core.sdk` and its views with its A2UI
entry (`core.sdk/a2ui`); its server part runs in its fragment instance, its client half in the page. The
page (`core.shell.browser`) draws what the runtime's view hub
sends. `devkit.app.node` bundles all of this.

Everything of an app runtime is under its one prefix, `/runtimes/<user>/<name>/`, on every host:
its JSON API (`api/<method>`), `content`, `attach`, the
WebSockets (`ws/runtime|events|storage`), `mcp`, the commands exposed to HTTP (`commands/<id>`)
and their declared routes (`http/<fragment>/<path>`), the forwarded fetch to a server part
(`fragments/<id>/<path>`) and its OpenAPI document (`.well-known/openapi.json`); the host
describes itself at `/.well-known/host.json`. The edge checks the token once at the prefix, and
the runtime's authorizer and path rules decide each call. A runtime with
`system.peers` is reachable from the peers it admits, at `/peers/<peerId>/runtimes/<user>/<name>/…`
on their side; only the HTTP routes cross.

## 2. Libraries (`packages/`)

### core.sdk

**Meaning.** The platform's model: the porcelain (Workspace, Mount, Project, Resource, resource views,
the adapter registry, typed tokens), the fragment format (`defineFragment` and its
contributions), how a fragment describes its views (A2UI) and the contract of its client half.
Every other module is written against it. It imports no runtime, host or React. It also holds who
may do what (`./access`) and the storages a host can open (`./files`).

**Provides.** `.`, `./schema`, `./a2ui`, `./views`, `./client`, `./access`, `./access/tokens`,
`./access/peer` and `./files`: see [its README](../packages/core.sdk/README.md).
**Requires.** `webrun-files` (the `FilesApi` type), `webrun-views`, `@cfworker/json-schema`;
`webrun-biscuit` (`./access/tokens`).

**Used by.** `.`: every other core package but the UI kit;
every fragment and sidecar; every application. `./views`: `core.host`, the fragments with views of
their own (`system.files`, `system.explorer`, `org.statewalker.fsm-process`, `.image`,
`.markdown`, `.pdf`, `.portable-text`). `./a2ui` and `./client`: `core.host`,
`core.shell.browser`; the fragments with views (`system.files`,
`system.explorer`, `system.s3`, and every `org.statewalker.*` but `javascript` and
`planner`); `apps/files` and `apps/notes` (tests). `./access`: `core.host`, `system.files` (path
access), and the fragments that check a caller's rights. `./access/tokens`: `core.host` (the edge
and the cells), the three hosts (the gateway's keys), `core.shell.browser` (`attenuate` for a
narrowed link), the applications' tests. `./access/peer`: `core.host` (`./edge`), `system.peers`.
`./files`: `core.host`, `core.host.node`, `core.host.browser`, `system.s3` (`./backend`).

### core.host

**Meaning.** What every host shares: the runtime, fragment-instance and profile cells (Durable
Objects on every host), the RPC each cell kind answers, the view hub, the adapters the runtime
provides (settings, vault store, access, page files), jobs, the kv store, the `sqlite` files
backend and the one HTTP and MCP entry (`./edge`). It is not a host by itself: the three below
are. `./edge` imports the main entry
only, and nothing else in the package imports it.

**Provides.** `.`: `RuntimeCell`, `FragmentCell`, `ProfileCell`, `Env`; `dispatch`, `METHODS`,
`isKind`, `isPublic`, `runtimePrefix`, `runtimeRoute`, `apiPath`, `contentPath`,
`connectionPath`, `connectionOf`; `RuntimeViews`, `PageFilesHub`, `sqlKv`, `dropTables`.
`./page`: the page's end of its storage connection (`servePageFiles`, `socketPort`,
`VaultResponder`). `./facet`: a server part loaded at run time (`ServerFacetCell`). `./testing`:
`Subscriber`, a test client of the view hub.
`./edge`: `edge(request, env, peer?)`, its one function: sign-in (the development issuer), the
token check, and everything of a runtime under its prefix `/runtimes/<user>/<name>/` (the public
methods, the content route, the WebSocket upgrades, the MCP server, the HTTP-exposed commands and
declared routes, the forwarded fetch to server parts, the runtime's OpenAPI document), and the
host's `/.well-known/host.json`; over a peer, only the HTTP routes under a prefix cross. Its MCP
server is internal and speaks MCP 2026-07-28 (stateless: `server/discover`, `tools/list`,
`tools/call`); a tool's questions (`ask-user`, an approval under Ask) reach a client that takes
elicitations as input requests.
**Requires.** `core.sdk` (with `./access` and `./files`); `db-sqlite-do`, `webrun-files`,
`webrun-files-rpc`, `webrun-files-sqlite`, `webrun-views`.

**Used by.** `.`: the three hosts, `devkit.app.node`, every application. `./page`:
`core.shell.browser`, `apps/files` (its scenario). `./facet`: `core.host.workerd`. `./testing`:
the applications' tests, `devkit.app.node` (`./hosts`). `./edge`: `core.host.node`
(`localHost().fetch`) and `core.host.workerd` (the runtime Worker's `fetch`); `system.peers/mesh`
takes it as a function argument.

### core.host.node

**Meaning.** The in-process host on Node: the app runtime's Durable Objects on CellB in one
process, their storage in memory or in a data directory, for
development servers and tests.

**Provides.** `.`: `localHost(catalog, { debug, data, env })` with `fetch`, `login`, `connect`,
`connectWith`, `api`, `sleep`, `alarms`, `runAlarms`, `disk`, `close`. `./backends`: registers the `node` files
backend and its watcher (`fs.watch`, recursive). `./testing`: `testApplication`, a fragment's test
application (its fragments only, driven through the edge), which the fragments' own tests run on.
**Requires.** `core.host` (with `./edge`), `core.sdk` (with `./access/tokens`); `cellb`,
`db-sqlite-do` (its types), `webrun-files-node`, `webrun-biscuit`.

**Used by.** Every application: its `src/hosts/entry-node.ts` (`./backends`) and its tests
(`localHost`); `devkit.app.node` (`./hosts`: the node host and the page for a person).

### core.host.workerd

**Meaning.** The Worker hosts (workerd, CellB on Node and in the browser, Cloudflare): the app
runtime's Worker with its three Durable Object classes and the edge as its fetch, one fragment's
Worker on Cloudflare, the config `workerd serve` runs a Worker from (workerd's Workflows engine
for its Workflows), and the deployment's wrangler configurations
generated from the catalog (a fragment's Workflows in its Worker).

**Provides.** `.`: `workerdConfig`, `checkWorkflows`, `RUNTIME_DURABLE_OBJECTS`, `cloudflareConfig`, `fragmentsOverServices`, `fragmentBinding`, `workerNameOf`,
`runtimeOf`, `cellEnv`, `FRAGMENT_ENTRYPOINT`. `./worker`: `runtimeWorker(catalog)`,
`fragmentWorker(fragment)`.
**Requires.** `core.host` (with `./edge`), `core.sdk` (with `./access/tokens`); `db-sqlite-do`;
`cloudflare:workers` for `./worker`.

**Used by.** `./worker`: every application's `src/hosts/entry-workerd.ts`, `devkit.app.node` (the
fragment Workers it builds). `.`: `devkit.app.node` (`cloudflareConfig`),
`apps/files` (tests).

### core.host.browser

**Meaning.** The browser host: CellB in the page's Dedicated Worker running the application's
Worker, the `opfs` and `local` files backends, and the store of folders the user picked
(`folderHandles` in IndexedDB), shared by the page and the worker. Like the other hosts, an
application starts it with one call.

**Provides.** `./worker`: `serveBrowserHost({ name })` (its OPFS pool `<name>`, its files
`<name>-files`; it answers the page's requests and relays its connections), `storageOf`. `.`:
`folderHandles`. `./backends`: registers `opfs` and `local`, watched with `FileSystemObserver` where the browser has it.
**Requires.** `core.host`, `core.sdk` (`./files`, `./access/tokens`), `webrun-files-browser`, `webrun-biscuit`; for
`./worker` `cellb` and `@sqlite.org/sqlite-wasm`; a browser or Dedicated Worker.

**Used by.** `./worker`: every application's `web/cellb-host.ts`. `.`: `core.shell.browser`,
`system.explorer` (client half). `./backends`: every
application's `src/hosts/entry-browser.ts`.

### core.shell.browser

**Meaning.** The platform's shell in a browser page: the workbench chrome (menu, status and
activity bars, dialogs, notifications, settings, the vault's prompt), DockView or the phone stack,
and the components client halves give, drawn with `webrun-views-react` and shadcn/ui. Below it, two
parts without React: how a page reaches its app runtime on each host, with the storages it holds and
serves (`./connection`), and the vault's client half (`./vault`).

**Provides.** `.`: `startPage(options)` (it applies the running application's brand: title, logo,
favicon, tokens and fonts, and it opens the application's initial `layout`, both from the runtime's
`describe`), `pageRegistry`, `configurePage`, and what client halves draw with: `useT`, `useModel`,
`runOn`, `useContextMenu`, `MenuItem`, `useDrop`, `DRAG_TYPE`, `dragProps`, `useNarrow`,
`useCoarse`. `./connection`: `configurePage`, `call`, `rt`, `run`, `content`, `connect`, `narrow`,
`servePageStorages`, `pageStorages`, `grantFolder`, `runPageItem`. `./vault`: `createVault`,
`unlockVault`, `seal`, `unseal`, `vaultAgent`, `pageVault`, `vaultPrompts`, passkeys; WebCrypto
only. `./styles.css`: the page's styles (shadcn/ui's tokens, DockView themed with them, the
editors' syntax colours), which an application's `web/styles.css` imports.
**Requires.** `core.host/page`, `core.host.browser`, `core.sdk` (with `./access/tokens`),
`system.workbench` (the surfaces it draws and the notifications it asks for, the one fragment the
page may name), `core.ui.view-shadcn`, `webrun-files-browser`,
`webrun-views(-react)`, `dockview-react`, React.

**Used by.** Every application's `web/main.tsx` (`startPage`) and `web/styles.css`
(`./styles.css`); the client halves of `system.explorer`, `org.statewalker.notes`,
`org.statewalker.sandbox` and `org.statewalker.fsm-process` (the hooks). `./connection`:
`system.explorer` (client half). `./vault`: `apps/files` (a script and tests), `apps/notes` (its
scenario).

### core.ui.view-shadcn

**Meaning.** The shadcn/ui kit: primitives and `cn()`, one copy for the renderer and the client
halves.

**Provides.** `.`: the components; `./styles`: the tokens' CSS.
**Requires.** Radix, `class-variance-authority`, `tailwind-merge`, `lucide-react`; React as a peer.

**Used by.** `core.shell.browser`; the client halves of `system.explorer`,
`org.statewalker.notes`, `.portable-text`, `.sandbox`, `.fsm-process` (its `Table` and `Alert`), `.git` (its history panel), `.office` (its viewers), `.compare` (its comparison);
every application (styles).

### geo.shape-tiles

**Meaning.** GeoJSON files of very many shapes in a fragment's server part: read piece by piece into
SQLite tables, found by place, changed with an undo, and given to a page as vector tiles that are kept
until something in them changes.

**Provides.** `ShapeTables` (a fragment's Durable Object extends or holds it), `Readings`, `Turns` and
`writeFrom` for its runtime half, `WORLD` (the maps of the web), `tilesOver`, `Kept`.
**Requires.** `webrun-files`; `@mapbox/vector-tile`, `@maplibre/vt-pbf`, `pbf`, `lineclip`.
**Used by.** `org.statewalker.drawing`, `org.statewalker.geo-layers`.

### geo.tile-archives

**Meaning.** Files of map tiles, PMTiles and MBTiles, read by ranges in plain JavaScript: what they hold,
one tile, and an MBTiles file written as PMTiles. A SQLite file is read without SQLite.

**Provides.** `openTiles`, `turned`, `NotTiles`, and the tables of a PMTiles file (`tableOf`, `frontOf`).
**Requires.** `pmtiles`.
**Used by.** `org.statewalker.map-archives`, `org.statewalker.geo-layers`.

### devkit.app.node

**Meaning.** Tooling, never loaded at run time: builds an application (its Worker for workerd and
CellB, its Cloudflare deployment, its page with the client halves and assets), serves its page in
development, and runs an application's cross-host scenario
on every host.

**Provides.** `appBuilder` (`buildWorkerd`, `buildWeb`, `buildCloudflare`), `servePage` (its
`hosts`: named hosts served from a folder of their own at their root, PeerShare's session
origins on the loopback), `copyAssets`, `webInputs`, `acceptWebSocket`, `bridge`. `./hosts`: `runOnHost(app, host, scenario)` on `node`, `workerd`,
`cloudflare` (`wrangler dev`), `cellb`, `bun` (its `cellb-server`) and `browser` (CellB in a
headless Chromium), `serve` (the page for a person), `serveLocalPage`, `withChromium`,
`cellbProject`, and the scenarios' kit (`viaFetch`, `devLogin`, `nodeMount`, `s3Target`,
`minimalPdf`).
**Requires.** `core.sdk`, `core.host`, `core.host.workerd`,
`core.host.node`; `cellb`, `rolldown`, `webrun-biscuit`, `playwright-core`,
`@aws-sdk/client-s3`; Node.

**Used by.** Every application's `scripts/` (build, run, its part of the scenario) and tests.

## 3. Fragments (`fragments/`)

Every fragment exports `.` (its `defineFragment`) and `./api` (its id and contract); one with a
server part exports `./server` too, and a catalog pairs the two with `withServer`. "Requires" names the fragments and runtime tokens it needs.

### Core fragments (`system.*`, shipped with the platform)

| Fragment | Meaning | Provides (to other modules) | Requires | Used by |
|---|---|---|---|---|
| `system.l10n` | The runtime's language and the `L10n` adapter that translates every fragment's keys from the bundles fragments and sidecars contribute. | `L10n`, `LOCALE_SETTING`, `DEFAULT_LOCALE` (`./api`) | `Settings` | 27 fragments; every application |
| `system.workbench` | The workbench and settings view objects; dialogs and notifications through the `Workbench` adapter; theme and language picker; the status and activity bars. No client half: the page draws it. | `Workbench`, `HelpSource`, `WORKBENCH_VIEW`, `SETTINGS_VIEW`, `STATUSBAR`, `ACTIVITYBAR`, `STARTBAR` (`./api`) | `system.l10n`; `Views`, `Settings` | 15 fragments; every application |
| `system.help` | The Help window: the pages, terms and groups every fragment gives through the workbench's `HelpSource`, in the interface language, searched in its instance's SQLite full-text index with the synonyms of its vocabulary, with related pages and the page of the view in front (F1); its client half draws it. | `ShowHelp`, `ShowViewHelp` (`./api`) | `system.workbench`, `system.l10n`; `Views`, `Settings`; client half: `core.shell.browser`, `core.ui.view-shadcn` | every application |
| `system.files` | The storage behind resources (a `FilesApi` per project, served from its instance), every files command, the `Text` view and the fallback text editor (its client half); the project change stream (runtime writes, hosts' watchers, scans); projects found by `.project/manifest.json`, their natures (contributed by fragments as detectors) and their settings scope; `./code-editor` is CodeMirror for other client halves, and `./language-server` gives it any server of the Language Server Protocol. | `ProjectFiles`, `FileContent`, `FileSelection`, `Text`, `OpenResource`, `ProjectChanges`, `Nature`, `MarkdownAdapter`, `DocumentEditor` (`./api`); core.sdk's `Projects` adapter; `./code-editor` | `system.l10n`, `system.workbench`, `core.sdk/access`; `Settings`, `Views` | 21 fragments; `apps/chat`, `apps/code-studio`, `apps/file-sync`, `apps/files`, `apps/notes`, `apps/peershare`, `apps/research`, `apps/sandbox` |
| `system.explorer` | The projects' files as tree view objects, file panels, properties and the mounts table, with their menus and keys; its client half draws them. | `FileSelection` (an adapter of `system.files`), `TITLE_MENU` (`./api`) | `system.files`, `system.workbench`, `system.l10n`; client half: `core.shell.browser` (with `./connection`), `core.host.browser`, `core.ui.view-shadcn` | `system.s3`; `apps/chat`, `apps/code-studio`, `apps/file-sync`, `apps/files`, `apps/notes`, `apps/peershare`, `apps/research` |
| `system.peers` | Which peers of an HTTPeers mesh may reach a runtime: the `Peers` adapter from a list its own instance keeps (peer ids, or `*`), and the admin commands that change it; `./host` is the HTTPeers transport, over the library `./mesh`: a host serves its edge to a mesh's members, and a peer's fetch reaches another peer's platform. | `Expose`, `Unexpose`, `ListPeers`, `ANY_PEER` (`./api`); `./host`; `./mesh` (`servePlatform`, `peersFetch`), `./mesh/libp2p` | `core.sdk/access/peer`; `httpeers-core`, `-bridge`, `-access`, `-libp2p` | `.file-sync`; `apps/code-studio`, `apps/file-sync`, `apps/files` |
| `system.s3` | S3 buckets mounted as projects' files: the connections, their page and dialog; `./backend` is the `s3` files backend; `./client`, its client half, also carries the old apps/files' data in a browser into the files application (`migrateFilesAppData`). | `./backend`, `./client` | `system.files`, `system.explorer`, `system.workbench`, `system.l10n`, `core.sdk/files` | `apps/files` |
| `system.jobs` | The app runtime's jobs (fragments' Workflows started through `ctx.jobs`, indexed by the runtime's `Jobs` adapter) for people, agents and MCP: list, follow (progress, the log from a stamp, the result) and cancel, as the caller (the starter or an admin; an agent cancels only its own), with the jobs fragments provide as their own (`Jobs.provide`: the FSM process runs); a Jobs list and a job view per member, drawn by its client half with the shadcn kit; the starter notified when a job ends. | `ListJobs`, `GetJob`, `CancelJob`, `ShowJobs`, `OpenJob` (`./api`) | `system.l10n`, `system.workbench` (`Workbench`); `Jobs`, `Views`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `.notes-export`; `apps/code-studio`, `apps/notes`, `apps/processes`, `apps/template`, `apps/research` |
| `system.fragments` | What this app runtime runs, and more of it from git repositories: the list of repositories (git addresses, folders of any storage with repositories or bundles), the versions that fit together, one consent for all an install brings, update, rollback, removal and proposals; `FragmentBuilds`, which writes a project's builds into a git repository of their own. Its server part holds webrun-vcs. | `ListFragments`, `SearchFragments`, `PlanInstall`, `InstallFragments`, `ProposeFragment`, `FragmentBuilds`, `BUILDS_FOLDER` (`./api`) | `Fragments`, `Settings`, `Views`; `system.files` (`ProjectFiles`), `system.l10n`, `system.workbench`; `core.sdk` (`./archive`); `@statewalker/vcs-*` | `.build-fragment`; `apps/code-studio` |
| `system.members` | Who may use the app runtime, on screen: a Team view per member (A2UI) and the commands that list the access list, give a role and take access back, each as its caller through the runtime's `Members`. It keeps nothing. | `ListMembers`, `SetRole`, `RemoveMember`, `ShowTeam` (`./api`) | `Members`, `Views`; `system.l10n`, `system.workbench` | `apps/research`, `apps/template` |
| `system.agents` | statewalker-ai's agent harness (Flue's loop, pi-ai's model connectors) in the application's own Worker: its six Durable Object classes declared by module (`./objects`, imported by the Worker only), an embedding host giving it the runtime's members (one harness workspace each), their projects under the path rules for agents, and the owner's model (her own settings) and key (her vault); the `Agents` adapter runs a member's turns, read as they come. "unavailable" on plain Node. | `Agents`, `GetAgentsStatus`, `SetProviderKey`, `ClearProviderKey` (`./api`); `./objects` | `system.files` (`ProjectFiles`), `core.sdk/access`, `@statewalker/ai-host-do`; `Settings`, `Vault` | `.assistant`, `.chat`, `.fsm-process`, `.wiki`; `apps/assistant`, `apps/chat`, `apps/code-studio`, `apps/research` |

### Our fragments (`org.statewalker.*`)

| Fragment | Meaning | Provides (to other modules) | Requires | Used by |
|---|---|---|---|---|
| `org.statewalker.hello` | The template's fragment, to copy: a view, a command for people, agents and MCP, a setting, a server part that counts. | — | `system.l10n`; `Views` | `apps/template` |
| `org.statewalker.notes` | Quick notes, each a Markdown file of one folder, the notes view, commands for people, agents and MCP; its client half writes a note in CodeMirror. | `Notes`, `NoteActions` (`./api`) | `system.l10n`, `system.workbench`, `system.files/code-editor`, `core.shell.browser`, `core.ui.view-shadcn` | `.notes-export`; `apps/notes`, `apps/sandbox` |
| `org.statewalker.notes-export` | An Export action on the notes view (the `NoteActions` point), exports kept in its instance, an Exports view; `export-slowly` exports as a job of the caller's, a batch per step of its Workflow "export", followed and cancelled through `system.jobs`. | — | `org.statewalker.notes`, `system.l10n`, `system.jobs` (`./api`: `OpenJob`); `Jobs`, `Views` | `apps/notes` (offered to add) |
| `org.statewalker.markdown` | Markdown resources: the `Html` view, `Outline`, recent notes, and the editor (CodeMirror beside a preview) as its client half. | `Outline`, `RecentNotes` (`./api`), `./client` | `system.files`, `system.l10n` | `apps/chat`, `apps/code-studio`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.portable-text` | A Markdown file edited as rich text, what Markdown files open in by default; the Markdown editor is beside it. | — | `system.files`, `system.l10n`, `core.ui.view-shadcn` | `apps/files` |
| `org.statewalker.image` | Image resources: `MetaView`, `ThumbView` and a viewer. | `MetaView`, `ThumbView` (`./api`) | `system.files`, `system.l10n` | `apps/chat`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.svg` | SVG files, changed in their own text, so that what no editor here knows stays as it was: opened in the editor of `org.statewalker.drawing` where that shows all of the file, else in its own. Its tools, layers and values are the page's to draw. The file runs no script and loads nothing. No commands and no server part. | `DRAWING_EDITOR` (`./api`) | `org.statewalker.drawing` (`DrawingFormats`, `EDITOR`) where the application has it, `system.files` (`FileContent`, `./editor-text`), `system.l10n`, `system.workbench` (`HelpSource`) | `apps/files`, `apps/kitchen-sink` |
| `org.statewalker.compare` | Two versions of a file side by side, Office documents by their text; other fragments give it the versions they keep. | `VersionSource` | `system.files`, `system.l10n`, `system.workbench`, `core.shell.browser`, `core.ui.view-shadcn` | `apps/code-studio`, `apps/file-sync`, `apps/files` |
| `org.statewalker.office` | Viewers for Word, Excel, CSV and PowerPoint files, drawn by its client half on Extend's engines; Word documents are edited there, or in DOCX Editor, and presentations in PPTX Editor. By command, Word, Excel, CSV and PowerPoint files are changed (words, paragraphs, cells, formulas, rows) and made from Markdown. | — | `system.files`, `system.l10n`, `core.shell.browser`, `core.ui.view-shadcn` | `apps/chat`, `apps/files`, `apps/research` |
| `org.statewalker.javascript` | JavaScript and TypeScript sources as views: syntax tree, source without types, minified, an outline as Markdown. | the views (`./api`) | `system.files` | `apps/files` |
| `org.statewalker.charts` | A chart of a CSV, TSV or JSON file, or of rows given with the call: one command, whose answer the page draws in a text, a chat or a tab. | — | `system.files`, `system.l10n`, `system.workbench` | `apps/chat`, `apps/notes`, `apps/research` |
| `org.statewalker.collections` | Collections of documents: files of any project chosen by paths and masks, kept as a small file; which of them the search has read, and what a chat or an agent is held to; files dropped on one, web pages and pasted text go to its own folder. | — | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.search` | `apps/chat`, `apps/research` | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.reports` | Pages made from a collection by a recipe, as a job: summaries, questions and answers, timelines, tables, quizzes, mind maps; every statement rests on exact words of a document, checked by code. | — | `system.files`, `system.l10n`, `system.workbench`, `system.jobs`, `system.agents`, `org.statewalker.build`, `org.statewalker.collections`, `org.statewalker.sites` | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.summaries` | What each file, folder and collection is about, in a few sentences of the owner's fast model, made once for each content as a job; off until an owner turns a project on. The search finds a file by its summary, and `overview` tells an agent what there is, as its caller may read it. | — | `system.files`, `system.l10n`, `system.workbench`, `system.jobs`, `system.agents`, `org.statewalker.build`, `org.statewalker.collections`, `org.statewalker.assistant` | `apps/chat`, `apps/research` |
| `org.statewalker.extractions` | Typed tables filled from files by the owner's fast model, as a definition (`*.extraction.json`) of files, tables and fields asks: a job that reads only what changed and writes Parquet files that SQL uses by name; every value checked by code and kept with the words that prove it. | `extractRows`, `readDefinition`, `tablesOf` (`./extract`) | `system.files`, `system.l10n`, `system.workbench`, `system.jobs`, `system.agents`, `org.statewalker.build`, `org.statewalker.collections`, `org.statewalker.sites` (`./checked`), `org.statewalker.sql-tables` | `apps/kitchen-sink` |
| `org.statewalker.drawing` | Drawings of shapes, texts and arrows, in files of one object a line (`*.drawing`): changed in steps by people and agents, each with an undo of their own; what is drawn is cut into vector tiles in a Durable Object of the drawing's own, and its editor draws them with MapLibre. It opens GeoJSON files too (`*.geojson`), with a million shapes. Other fragments add kinds of objects (`ObjectKinds`) and files of their own (`DrawingFormats`). | — | `system.files`, `system.l10n`, `system.workbench` | `apps/kitchen-sink` |
| `org.statewalker.map-archives` | Base maps that the server keeps for itself: regions of the map of the world, planned by name or by area, copied once as one file with the fonts and icons, shared by all users of the server, and given to pages as tiles and styles, so that no page asks another server. | `BaseMaps` (`./api`), `mapIn`, `baseStyle` (`./map`), `simpleMapIn`, `simpleBase` (`./simple`, without WebGL), `drawsSimply` (`./look`) | `system.l10n`, `system.jobs`, `system.workbench`, `core.shell.browser`, `core.ui.view-shadcn` | `apps/kitchen-sink` |
| `org.statewalker.geo-layers` | GeoJSON files as layers of maps, and tables or SQL queries with places where `org.statewalker.sql-tables` is there, each in an instance of its own: cut into vector tiles, described (its properties and their values) and searched by place and by property, changed with an undo; files of map tiles (PMTiles, MBTiles) shown as they are. No view of its own: maps draw them. | `GeoLayers` (`./api`) | `system.files`, `system.l10n`, `geo.shape-tiles`, `geo.tile-archives` | `apps/kitchen-sink` |
| `org.statewalker.maps` | Maps with places and layers on them, as files (`*.map.json`) that people and agents change, each change with its undo: an editor on MapLibre, or on Leaflet without WebGL, over the server's base maps, with GeoJSON files, tables, queries and files of map tiles as layers colored by a property, and a map inside a note. No server part. | — | `org.statewalker.map-archives`, `org.statewalker.geo-layers`, `system.files`, `system.l10n`, `system.workbench` (`HelpSource`) | `apps/kitchen-sink` |
| `org.statewalker.pdf` | PDF resources in a viewer on EmbedPDF, its client half. | — | `system.files`, `system.l10n`, `org.statewalker.office` (its viewers' frame), `org.statewalker.ocr` (the text of scanned pages), `core.shell.browser`, `core.ui.view-shadcn` | `apps/chat`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.image-tools` | Pictures made of others: smaller, converted to JPEG, PNG or WebP, cut, turned, mirrored, parts of them hidden, marked with a text or a logo, copied without what the camera wrote. Always new files, by MozJPEG, libwebp and `fast-png` in a Worker of its own. | — | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.image` (boxes drawn in its viewer), `org.statewalker.pdf-tools` (its `./tools`, for commands that make files), `org.statewalker.ocr` (files lent to a Worker) | — |
| `org.statewalker.document-tools` | PDFs made from Markdown, for `new-document` of `system.files`; documents saved in another format (PDF, Word, PowerPoint, Markdown), and several joined into one as chapters. By pdfmake, in a Worker of its own, with Roboto. | `DocumentEditor` for `.pdf` | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.pdf-tools` (its `./tools`, for commands that make files), `org.statewalker.ocr` (files lent to a Worker) | — |
| `org.statewalker.pdf-tools` | PDFs made of others: merged, split, their pages kept, reordered, left out or turned, made smaller, protected with a password, words and areas blacked out; scans with their recognized text laid over them; PDFs of pictures and pictures of pages. Always a new file, by pdf-lib, MozJPEG and PDFium in a Worker of its own. | — | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.ocr` (files lent to a Worker by ranges; the places of a scan's words), `org.statewalker.pdf` (areas marked in its viewer; which pages have no text) | — |
| `org.statewalker.ocr` | The text of scanned PDF pages and of pictures, recognized by Tesseract in a Worker of its own, as a job, and kept by a file's content: pictures are documents to the search, the wikis and `read-document`. Its languages are files the application ships. | `TextRecognition` | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.build` (its chain reads the files again) | `org.statewalker.pdf`, `apps/chat`, `apps/notes`, `apps/research` |
| `org.statewalker.transcripts` | What is said in a recording or a video, as a new file beside it: a text with its times, or subtitles; recordings are documents to the search, the wikis and `read-document`, heard in the background; a player with the text below it, which loads large files by ranges. Heard by OpenAI's Whisper on ONNX Runtime in a Worker of its own, as a job that goes on where it was, and kept by a file's content. The model is a file the application ships; an owner may choose a speech service outside instead (OpenAI-compatible, or Cloudflare Workers AI). | — | `system.files`, `system.l10n`, `system.workbench`, `system.jobs`, `org.statewalker.ocr` (files lent to a Worker by ranges), `org.statewalker.pdf-tools` (its `./tools`, for commands that make files) | — |
| `org.statewalker.translate` | A Word or PowerPoint file, a Markdown page, a text or subtitles in another language, as a new file beside it, by the owner's model; headings, tables, links, code, formulas and times stay as they are. Taken apart into pieces whose formatting is marks, asked in parts with a schema and no tools, each answer checked; a job that asks nothing twice. A translation is brought up to date with a person's corrections kept, and follows the project's table of terms. | — | `system.files`, `system.l10n`, `system.workbench`, `system.agents` (the owner's model), `system.jobs`, `org.statewalker.pdf-tools` (its `./tools`, for commands that make files), `org.statewalker.office` (its `./package`: the parts of an Office file), `org.statewalker.doc-versions` (a version kept first) | — |
| `org.statewalker.web-pages` | Web pages and pasted text kept as Markdown files, a page read again to tell what changed; e-books (`.epub`) read by chapter by the search, the wikis and `read-document`, and shown so in a reading view, its client half. | `PageSource` | `system.files`, `system.l10n`, `system.workbench`, `org.statewalker.compare` (its archive reader), `org.statewalker.markdown` (its renderer) | `apps/chat`, `apps/research` |
| `org.statewalker.assistant` | Agent sessions on statewalker-ai's harness through `system.agents` (on plain Node, or before the owner chose a model, a turn says why), whose tools are the commands fragments expose to agents, under an Allow/Review/Ask/Block policy; the `AgentRunHooks` (before an agent run's first tool call), the `AgentContext`, `AgentPlugin` and `AgentCommands` points; `RunTurn`, a turn of a session another fragment keeps. | `AgentCommands`, `AgentContext`, `AgentPlugin`, `RunTurn` (`./api`) | `system.workbench`, `system.l10n`, `system.agents` (`./api`) | `.chat`, `.git`, `.mcp-servers`, `.planner`, `.todos`, `.wiki`; `apps/assistant`, `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.planner` | An agent plugin only: a skill that joins every assistant session. | — | `org.statewalker.assistant/api` | `apps/assistant` |
| `org.statewalker.mcp-servers` | Outside MCP servers whose tools the agents use: added by the owner for everyone (the key in their vault) or by a member for themselves, each tool a command while the application runs (a read when the server marks it so, else a write), its answers marked as outside text; private addresses refused; an MCP servers view per member. | `AddServer`, `ListServers`, `ShowServers` (`./api`) | `org.statewalker.assistant` (`AgentCommands`), `system.l10n`, `system.workbench`; `Vault`, `Views`; `@modelcontextprotocol/client`, `@statewalker/ai-environment` | `apps/assistant`, `apps/chat`, `apps/code-studio` |
| `org.statewalker.todos` | The user's todo list in its instance; agents list and add; an `AgentContext`. | — | `org.statewalker.assistant/api`, `system.l10n` | `apps/assistant` |
| `org.statewalker.floor-plan` | Floor plans in drawings: walls, doors that go with them, and the plan as a model in three dimensions. The example of kinds of objects added to `org.statewalker.drawing`. | — | `org.statewalker.drawing` (`ObjectKinds`, `Drawings`), `system.files`, `system.l10n`, `system.workbench` | `apps/kitchen-sink` |
| `org.statewalker.household` | An application installed into a workspace, without code of its own: the perspective Household, places for files, notes, the assistant and sharing at home. | — | — | `apps/kitchen-sink` |
| `org.statewalker.research` | An application installed into a workspace, without code of its own: the perspective Research, places for reading and comparing many documents. | — | — | `apps/kitchen-sink` |
| `org.statewalker.development` | An application installed into a workspace, without code of its own: the perspective Development, places for a project's code, the assistant beside it, and what runs. | — | — | `apps/kitchen-sink` |
| `org.statewalker.tally` | A count its server part keeps, with +1 and Reset. | — | `system.l10n` | `apps/assistant` |
| `org.statewalker.sandbox` | Unreviewed code in an iframe on a random origin with its own CellB runtime, reaching the system only through a broker in the page under a narrowed token. | `./grant` | `system.workbench`, `core.shell.browser`, `core.ui.view-shadcn` | `apps/sandbox` |
| `org.statewalker.chat` | Many agent sessions (sandclaw's chat-mini), each turn run through the assistant's `RunTurn`; a Sessions view and a view per session, drawn by its client half with the shadcn kit. | — | `org.statewalker.assistant/api`, `system.l10n`; `Views`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.developer` | How the assistant works on a project: its way of working, the project in front and its `AGENTS.md`, one command that builds and says all that is wrong (`Check`: builds, tests, page), first questions, and a chat opened with the errors written (`Fix`). No state and no server part. | — | `org.statewalker.assistant`, `.build`, `.build-tests`, `.chat`, `.preview` (their `api`), `system.files`, `system.help`, `system.workbench`, `system.l10n` | `apps/code-studio` |
| `org.statewalker.wiki` | Every top-level folder of a project is a wiki: the sections of its Markdown and text files, in the search fragment's index (`org.statewalker.search`). Search ranks them (BM25, FTS5) and cites `[[/<path>#<section>]]`. `ask` answers from them through `system.agents`' `Model`, the owner's model (or quotes them), keeping only verified citations, and answers and reports are saved as frozen snapshots. Search, ask and the list of wikis are agents' and MCP's reads, and an agent plugin points sessions at them. A change to a wiki's pages has the search's index follow it in the background, on `org.statewalker.build`'s chain. The wiki viewer (answers with citation chips, cited sections, saved answers and reports) is its client half. | — | `org.statewalker.search/api` (`Search`, `Status`, `Reindex`, `GetBlock`), `system.files` (`ProjectFiles`, `ProjectChanges`, `OpenResource`), `system.l10n`, `org.statewalker.assistant/api` (`AgentPlugin`), `system.agents/api` (`Model`); `Views`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/chat`, `apps/code-studio` |
| `org.statewalker.peershare` | Local HTTP services shared with invited Guests (sandclaw's PeerShare): each member's Sharer (a name and the Services, `bridged` or `direct` by httpeers-share's target rules) in its instance, commands for people only, a Sharer view and a Guest view whose data models give the page the Services, the relay and the Invite page. The mesh runs in the page (`client/mesh/`): the Sharer is the hub of its own mesh, Guests join with one-time Invites, and Services are served and probed through the local proxy or directly. Its client half draws the Sharer and the Guest with the shadcn kit; a Guest opens each Service in a session origin of its own, served by the session shell (`shell/`, built into its assets): `ps-<name>.localhost` on the loopback, a deployment's zone elsewhere. | — | `system.l10n`; `Views`; `@statewalker/httpeers-share`, `-hub`, `-member`, `-libp2p`, `-access`, `-core`, `webrun-http-browser`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `.preview`; `apps/code-studio`, `apps/file-sync`, `apps/peershare` |
| `org.statewalker.fsm-process` | The FSM process explorer's surfaces as views per principal (the library, a Start form, the runs, a run whose requests are answered or declined, cancelled or terminated) and the debugger's panels, each a view (an owner's), drawn by its client half with the shadcn kit, on statewalker-fsm's engine in its instance (its storage, its alarm, its lock); its runs listed, followed and cancelled in the Jobs views (a `JobSource` from its `start`). | — | `system.l10n`; `L10n`, `Views`, `Jobs` (where the runtime has it); `fsm.process` (vendored); client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/processes` |
| `org.statewalker.git` | A project's history in its own `.git` on webrun-vcs, interoperable with the git CLI (a mount, or a project folder by its URI; the git nature): status, diff, staging, commit, log, branches, switch, merges and conflicts, restore, remotes, push, pull, synchronizing and cloning (smart HTTP, HTTPeers), the history written to and read from one file (git bundles), for people, agents and MCP; `.git` reached as the caller may, hidden from agents by its default rule, who are told the history and commit once their person allows it; checkpoints of every project before an agent runs (`AgentRunHooks`), in a hidden repository of its instance, and their restore; a Git view per member and project, drawn by its client half with the shadcn kit; in the files panels the branch, letters, colours and a Git menu, and in the code editors the changed lines. | `GitMesh` (`./api`, for HTTPeers remotes), `GitServer` (a repository served to a peer) | `system.files` (`ProjectFiles`, `ProjectsOf`, `ProjectChanges`, `Nature`), `system.l10n`, `org.statewalker.assistant` (`AgentRunHooks`); `Views`; `@statewalker/vcs-commands`, `vcs-store-files`, `vcs-transport`, `vcs-transport-httpeers`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `.file-sync`; `apps/code-studio`, `apps/file-sync`, `apps/files` |
| `org.statewalker.doc-versions` | Versioned documents: a document (.docx, .xlsx, .pptx, .odt, .ods, .odp) taken apart into its ZIP parts, each version a commit of them in a hidden bare repository of its instance (git's own layout on webrun-vcs, never the project's `.git`); versions saved (by hand, and by the change stream for a document that has some), listed, compared part by part (one part's unified diff), reconstructed, downloaded, named (a named one is kept for good) and restored, for people, agents and MCP, filtered per caller down to each part; a versions view per member and document, drawn by its client half with the shadcn kit, two versions side by side where `org.statewalker.compare` is there. | `DocumentFormat` (`./api`: a format another fragment adds) | `system.files` (`ProjectFiles`, `FileContent`, `ProjectChanges`, `FileSelection`), `system.l10n`, `org.statewalker.compare` (`VersionSource`, its `./archive`); `Views`; `@statewalker/vcs-commands`, `vcs-core`, `vcs-store-files`, `vcs-utils`; `fflate`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/files` |
| `org.statewalker.folder-sync` | Two folders on any storages kept the same, both ways: a change is copied as it is made, and both folders are checked whole from time to time; a file changed in both, and many files deleted at once, wait for a person; an icon on both folders in the explorer with the other's path, the run's progress, and a view of every pair. Its engine (`./engine`, on webrun-builder) keeps any two `FilesApi` the same over a third one. | `PairFolders`, `ListPairs` (`./api`); `openSync` (`./engine`) | `system.files` (`ProjectFiles`, `ProjectChanges`, `FileMarks`, `FileProgress`, `FileStatus`, `FileActions`), `system.explorer` (`Reveal`), `system.workbench` (`Workbench`), `system.l10n`; `Access`, `Settings`, `Views`; `webrun-builder` | `apps/code-studio`, `apps/files` |
| `org.statewalker.file-sync` | A project shared with one peer of an HTTPeers mesh and kept in sync by git (commit, pull with a merge, push; conflicts left for a person): shares the owner makes, each bound to its peer and to a grant narrowed to the serve commands, which answer git's smart HTTP for that share only; joins kept with their grant in its instance; a Sync view per member (A2UI). | `GitMesh` (for `org.statewalker.git`), `./host` (`joinMesh`, `peersMeshLink`) | `org.statewalker.git` (its commands, `GitServer`, `./project`), `system.files`, `system.peers`, `system.l10n`; `Views`; `core.sdk/access` | `apps/code-studio`, `apps/file-sync` |
| `org.statewalker.search` | Full-text search of the projects' files, of every type the application can read as text, on statewalker-search's SQLite indexer (FTS5) in its instance's own SQL storage: one index per project (and per mount for its files outside projects), filled by three steps of the build fragment's chain (`Step`), filtered per caller at query time (`access.check`, agents included). Beside the words, a setting each: by meaning (model2vec vectors, where the application ships a model) and by parts of words (n-grams, off by default). `search` and `status` are agents' and MCP's reads; `reindex` and `block` serve the views and the wiki; a search view per member, drawn by its client half with the shadcn kit. No symbol index. | — | `org.statewalker.build/api` (`Step`, `Products`), `system.files` (`ProjectFiles`, `ProjectChanges`, `OpenResource`), `system.l10n`; `Views`, `Projects`; `@statewalker/indexer-sqlite`, `indexer-fulltext`, `@statewalker/db-sqlite-do`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `.wiki`; `apps/chat`, `apps/code-studio`, `apps/notes`, `apps/research` |
| `org.statewalker.sites` | Sites the assistant writes from chosen files: a folder of Markdown pages following a tree of topics (`contents.md`: paths and masks of the sources, topics with what should go in each); per topic the pieces of the files searched and judged, written from the facts found alone, each statement verified by code (exact words, numbers, totals) and by a second request, written again once or removed; a report (`verification.md`) with what disagrees; how much of the files a site uses measured when asked (`coverage-report.md`: precision, recall, F1, the facts left out, which can be ticked or added); pages out of date rewritten, or only marked, when files change; each run a job; a site built as a project of notebooks (`build`), with live charts of the tables among its sources; an answer or any text added as a page once its quotes are checked (`add-page`, and `./quotes` for other fragments); a guide for agents; page states and actions in the explorer. | `SiteJobs` (its own) | `org.statewalker.build` (`Products`), `system.agents` (`Model`), `system.files` (`FileContent`, `FileStatus`, `FileActions`, `ProjectChanges`, `ProjectFiles`), `system.jobs` (`CancelJob`), `system.l10n`, `system.workbench` (`Workbench`); `Access`, `Jobs`, `Settings` | `apps/chat`, `apps/code-studio` |
| `org.statewalker.sql-pages` | Pages made of queries alone, as in SQLPage: a `.sql` file whose queries name components (title, text, number, choice, chart, table, link) shown as a page, computed in the page over the data files beside it. A choice gives `$name` a bound value and runs the queries that use it again; a query that fails says so in its place, at its line; a page only reads, and data are never HTML. Agents and MCP read what it shows by a command. No server part. | — | `org.statewalker.sql-tables` (`QuerySql`, `./client`, `./sources`, `./statements`), `system.files` (`FileContent`, `FileActions`), `system.l10n`, `system.workbench` (`HelpSource`); client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/kitchen-sink` |
| `org.statewalker.sql-tables` | Data files as tables, asked in SQL: CSV, TSV, Parquet, JSON, Arrow and the tabs of an Excel file; several in one database, a small file that names its tables and follows files that move; a query kept in a `.sql` file asks the database of its folder; a view with an editor that completes, and the rows, computed in the page, as a table or a chart, saved as CSV or Parquet; the same for agents and MCP by commands, on the host. DuckDB as one WebAssembly build for the page and every host; a query reads its files alone and changes nothing, and values for its `$names` are bound. | — | `system.files` (`FileContent`, `FileActions`, `FileMoves`, `./code-editor`), `system.l10n`, `system.workbench` (`HelpSource`); DuckDB given by the application's entry (`./engine`, `./node`, `./workerd`); client half: `core.shell.browser`, `core.ui.view-shadcn` | `.sql-pages`; `apps/kitchen-sink` |
| `org.statewalker.typescript` | TypeScript's language service (TypeScript's JavaScript API, `typescript-js` 6.x) over a project's code as the caller sees it: a file's project is the folder with `.project/manifest.json` above it, else its mount; its files re-read when the change stream moves, each caller's service holding only what their path rules let them read (agents included), a hidden file refused as a missing one. Symbols, diagnostics, quick info and definitions are agents' and MCP's reads; completions are an editor's. The TypeScript editor (CodeMirror with this service as its language server, by the `lsp` command) is its client half. The code studio's symbol source: there is no symbol index. | `./libs` (`useTypeScriptLibs`, `fetchLibs`), `./node` (`nodeLibs`) | `system.files` (`FileContent`, `ProjectFiles`, `ProjectChanges`, `OpenResource`, `./code-editor`, `./language-server`), `system.l10n`; `Access`, `Projects`; `typescript-js` | `apps/code-studio` |
| `org.statewalker.build` | The build system builder fragments contribute to: a `Builder` per build kind, run on webrun-builder (incremental, resumable), triggered by the change stream (`ProjectChanges`), as the runtime's own work; each builder's state in its own instance (`./builder`: `stateServer`, `instanceStorage`), output to the manifest's output folder (`outputFolder`); build, status, problems and clean for people, agents and MCP, filtered per caller; a Problems view per member and a status-bar item, failures and recoveries notified; each build a job (its Workflow `build`, one step per task, its steps in the runtime through `Fragment.steps`), so it resumes after a host restart, shows in the Jobs views and Clean cancels it. | `Builder`, `outputFolder` (`./api`); `./builder` for builder fragments | `system.files` (`ProjectFiles`, `ProjectChanges`), `core.sdk` (`Projects`, `Jobs`), `system.l10n`, `system.workbench` (`Workbench`, `STATUSBAR`); `Views`; `@statewalker/webrun-builder`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `.build-astro`, `.build-bundle`, `.build-fragment`, `.build-modules`, `.build-notebooks`, `.preview`; `apps/code-studio`, `apps/research` | `apps/code-studio` |
| `org.statewalker.build-astro` | A builder of Astro sites: cellb.dev's astro-builder (vendored, MIT) builds an Astro project into Astro's Cloudflare output (`wrangler.json`, `server/entry.mjs`, `client/`) on esbuild-wasm and compiler-rs WebAssembly, built again when a file it read changes, a failure as a problem with the last good site kept; in a Worker its host's Worker Loader loads (`bindings: { loader: true }`, `ctx.loader`: workerd, Cloudflare, CellB), where the project's code reaches none of the host's bindings, else, on a host that trusts its projects' writers (`./trust`), in its own realm (Node, a cross-origin isolated browser page), refused with a problem elsewhere; the nature of a project with an `astro.config.*`. | — | `org.statewalker.build` (`Builder`, `./builder`), `org.statewalker.build-bundle` (`./esbuild`), `org.statewalker.preview` (`PreviewSource`, `./pages`), `system.files` (`Nature`); `@statewalker/webrun-bundler`, `@statewalker/webrun-modules`, `esbuild-wasm`, `@napi-rs/wasm-runtime` | no application yet |
| `org.statewalker.build-bundle` | A builder of server bundles: a project's entry bundled with its imports by webrun-bundler on esbuild-wasm into the output folder, built again when a file it read changes, esbuild's errors and warnings as problems; the nature of a Worker project (`wrangler.json(c)`, `wrangler.toml`). | `./esbuild` (`useEsbuild`, `esbuildFrom`: how a host gives it esbuild) | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/webrun-bundler`, `esbuild-wasm` | `.build-astro`, `.build-fragment`, `.build-tests`; `apps/code-studio` |
| `org.statewalker.build-fragment` | A builder of fragments: a project that holds a fragment's sources becomes the archive a running application installs (`fragment.json`, one module per half and the styles), committed to a git repository of its own (`.git-dist`), by the recipe of `core.sdk` (`./archive`) on esbuild-wasm. One task per half, so an edit rebuilds only the half that reads the file; a failed half is a problem at its file and line and the last good archive stays. It runs the project's definition alone, in a Worker with no bindings and no network, to list its commands and permissions, and installs nothing by itself: `RunHere` asks the runtime's owner. `Release` keeps a build of committed sources as a stable version. | `Release`, `RunHere` (`./api`) | `system.fragments` (`FragmentBuilds`), `org.statewalker.git` (`./api`), `org.statewalker.build` (`Builder`, `./builder`), `org.statewalker.build-bundle` (`./esbuild`), `core.sdk` (`./archive`); `@statewalker/webrun-bundler` | `apps/code-studio` |
| `org.statewalker.build-modules` | A builder of client modules: each TypeScript, JSX or JavaScript source transformed on its own by webrun-modules into a browser's ES module (relative imports to `.js`, packages to a CDN, in the version of `package.json`, or bare), Tailwind stylesheets made from the classes used, other files copied; the template "App" (React, Tailwind, a script with a table); syntax errors as problems; the nature of a web page (`index.html`). | — | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/webrun-modules`, `@statewalker/webrun-tailwind` | `apps/code-studio` |
| `org.statewalker.build-notebooks` | A builder of sites of notebooks: each Markdown or Observable Notebook Kit notebook compiled by `@statewalker/notebook-build`'s stages into a page, with the site's menu, that runs its cells in the browser (npm imports and the runtime from a CDN); the project's modules that cells import transformed, other code left out, data copied; a cell that does not compile as a problem at its line; the nature of a project with a `notebooks` folder. | — | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/notebook-build`, `@statewalker/webrun-modules`, `linkedom`, `markdown-it` | `apps/code-studio` |
| `org.statewalker.build-tests` | A runner of a project's tests, as a builder that runs after the others (`BuilderSpec.last`): Vitest itself, one test file at a time, each bundled on esbuild-wasm and run in a Worker of its own that the host's Worker Loader loads (`bindings: { loader: true }`), with no network and no binding. An edit runs again only the files it reaches; a failure is a problem at its file and line, a row of the Tests view and an agent's answer (`RunTests`, `ListTests`); the nature of a project that holds a test file. | — | `org.statewalker.build` (`Builder`, `Build`, `./builder`), `org.statewalker.build-bundle` (`./esbuild`), `system.files` (`Nature`, `ProjectFiles`), `system.l10n`, `core.shell.browser`; `@statewalker/webrun-bundler`, `vitest` (bundled) | `apps/code-studio` |
| `org.statewalker.preview` | A project's build output on a session origin of its own (PeerShare's session shell, `org.statewalker.peershare/session`), framed in a member's preview view, read as the member through the content route, reloaded when a build writes it; COEP and CORP on what it serves when the page is cross-origin isolated. What the output has no file for goes to the fragment that answers for the project, passed to its server part as the member. | `PreviewSource`, `PageChanged` (`./api`); `./pages` for the server part that answers | `org.statewalker.build/api` (`outputFolder`, `Build`), `org.statewalker.peershare` (`./session`), `system.files`, `system.l10n`; `Views`; client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/code-studio` |
| `org.statewalker.workers` | A project's own Worker, which its `wrangler.json` names, run behind the project's preview: its Durable Objects, each in a facet of the project's instance, keep their data over a new build; static files, `.dev.vars`, alarms, and a log whose errors are at their lines in Problems too | — | `system.files`, `system.l10n`, `system.workbench`; contracts only: `fragment.build`, `fragment.build-bundle`, `fragment.preview`, `fragment.scripts` | `apps/code-studio` |
| `org.statewalker.deploy` | A project deployed: a release, its built pages and its scripts, runs in a read-only folder of its own (`resource://deployed/<name>`), with data, variables, a grant and schedules of its own, for the runtime's members; going back to an earlier release keeps the data, and a release runs where there are neither builders, editors nor git; exported, it is a folder that wrangler and CellB start without the platform | — | `system.files`, `system.l10n`, `system.workbench`; contracts only: `fragment.build`, `fragment.git`, `fragment.preview`, `fragment.scripts` | `apps/code-studio` |
| `org.statewalker.scripts` | A project's TypeScript files run on the platform: a file with a default export is a script, built with its imports and npm packages as it changes and run by hand in a Worker of its own, which reaches nothing of the host; each run is kept with its answer, its log and its error at its line; its scripts share a SQLite database and blobs, shown in a Data view; they read the project's files, and write a folder or run commands only under a grant that an administrator gives; variables, and secrets of the owner's vault; its last versions are kept, any of them put in use again; a template to start from; a schedule runs one by itself; one answers requests as the project's page, opened in the preview; one named after a data file (`data/weather.json.ts`) makes it for the project's pages; agents, here and over MCP, write, run and correct them with a guide, and ask before they set a schedule; a view per member. Off on CellB on Node and Bun until the operator turns them on. | — | `org.statewalker.assistant/api` (`AgentPlugin`), `org.statewalker.build` (`Builder`), `org.statewalker.build-bundle` (`./esbuild`), `org.statewalker.preview` (`PreviewSource`, `./pages`), `system.files` (`Nature`), `system.l10n`, `system.workbench`; a Worker Loader; client half: `core.shell.browser`, `core.ui.view-shadcn` | `apps/code-studio` |
| `org.statewalker.matrix` | Matrix chat in the workbench: a Matrix view framing cellb.dev `apps/matrix`'s browser client on its own origin, pointed at a homeserver on CellB the fragment does not run (`pnpm matrix node` or `pnpm matrix browser`); two settings, `client` and `homeserver`; when no homeserver answers, the view says so and names the command that starts it. No server part. | `ShowMatrix`, `frameUrl` (`./api`) | `system.l10n`; `Views`; client half: `core.shell.browser`, `core.ui.view-shadcn` | no application yet |

## 4. Applications (`apps/`)

### apps/notes

**Meaning.** The notes application:
the files, the explorer, Markdown and PDF, and quick notes, as a configuration of fragments with
its hosts, its page and its tests. Its part of the cross-host scenario is the platform's model on
notes runtimes: runtimes from one application (an overlay adding a fragment), views from other
fragments, isolation, settings by scope, fragments installed and removed while it runs, the
vault, laziness, sleep and wake, the UI as view objects, attach, the files commands, the host's
storages, the workbench, MCP, identity and access, export and import, and the notes export as a
job.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx` (its first files), `scripts/build.ts`,
`scripts/run.ts` (`<host>`: `scripts/scenario.ts` on every host, then attach in two tabs in the
browser; `serve`), `tests/`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.files`, `system.explorer`,
`system.l10n`, `system.workbench`, `system.help`, `system.jobs` (with their sidecars), `org.statewalker.markdown`,
`.pdf`, `.ocr`, `.notes`; `.image` and `.notes-export` offered to add.
**Used by.** Nobody: an application.

### apps/assistant

**Meaning.** The assistant application: the workbench, a todo list, a tally,
agent sessions under the user's policy on `system.agents` and the planner's agent plugin, as a
configuration of fragments (`application.ts`, `catalog.ts`) with its hosts, its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`serve`), `tests/`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.l10n`, `system.workbench`, `system.help` (with their sidecars),
`system.agents`, `org.statewalker.assistant`, `.mcp-servers`, `.planner`, `.tally`, `.todos`.
**Used by.** Nobody: an application.

### apps/chat

**Meaning.** The chat application (sandclaw's chat-mini and wiki-viewer): the files, the
explorer and the viewers, plus `org.statewalker.chat` (agent sessions run through the assistant
on `system.agents`) and `org.statewalker.wiki` on `org.statewalker.search`, as a configuration of fragments with its hosts,
its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`serve`), `tests/` (`agents.test.ts`: chat sessions on the harness, whose agent searches a wiki).
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`, `system.help`
(with their sidecars), `system.agents`, `org.statewalker.markdown`, `.image`, `.pdf`, `.ocr`,
`.assistant`, `.chat`, `.wiki`.
**Used by.** Nobody: an application.

### apps/research

**Meaning.** The research application (NotebookLM's shape): collections of documents, chats held to
one, and reports made from it, as a configuration of fragments with its hosts, its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`: a collection, a table made from it, a changed source, a chat).
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`, `devkit.app.node`, `system.files`,
`system.explorer`, `system.l10n`, `system.workbench`, `system.help` (with their sidecars), `system.agents`,
`system.jobs`, `org.statewalker.collections`, `.reports`, `.summaries`, `.chat`, `.assistant`, `.search`, `.build`,
`.markdown`, `.office`, `.image`, `.pdf`, `.ocr`, `.charts`.
**Used by.** Nobody: an application.

### apps/kitchen-sink

**Meaning.** Every fragment of the platform but the examples in one application, with sample files of
every kind, to see and test how they work together.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx` (writes the samples into a new workspace),
`scripts/build.ts`, `scripts/run.ts` (`cellb`, `browser`, `workerd`: its scenario), `scripts/server.ts`
and `server/` (its installation on a server, in a container).
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`, `devkit.app.node`, and every
fragment but `org.statewalker.hello`, `.tally`, `.planner` and `.sandbox`.
**Used by.** Nobody: an application.

### apps/files

**Meaning.** The files application (the old `apps/files` on the platform):
the explorer over every storage (S3 among them), the editors and the workbench, as a configuration
of fragments with its hosts (S3 enabled beside each host's own backends), its page (which carries
the old app's data over) and its tests: most of the platform's end-to-end tests run on it.

**Entry points.** `src/hosts/entry-*.ts` and `backends.ts`, `web/main.tsx`, `scripts/build.ts`,
`scripts/run.ts` (`<host>`: `scripts/scenario.ts`, the S3 step; in the browser `scripts/page.ts`
and `scripts/phone.ts`, the page by clicks; `serve`), `tests/` (22 files).
**Uses.** `core.sdk`, `core.host`, the three hosts,
`core.shell.browser`, `devkit.app.node`, `system.files`,
`system.explorer`, `system.s3`, `system.peers`, `system.l10n`, `system.workbench`, `system.help` (with their
sidecars), `org.statewalker.markdown`, `.portable-text`, `.image`, `.javascript`, `.pdf`.
**Used by.** Nobody: an application.

### apps/code-studio

**Meaning.** The code studio: a TypeScript project edited with its language service, built,
previewed, kept in git and searched, with an assistant that works on it and a checkpoint before
each of its runs. A project can be shared and kept in sync with peers, and any folder kept the same in
another storage.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`, `node`, `serve`, `screenshots`), `tests/`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`, `devkit.app.node`,
`system.files`, `system.explorer`, `system.l10n`, `system.workbench`, `system.help`, `system.agents`,
`system.peers`, `org.statewalker.typescript`, `.markdown`, `.build`, `.build-bundle`,
`.build-fragment`, `.build-modules`, `.build-notebooks`, `.build-tests`, `.preview`, `.scripts`, `.assistant`, `.chat`, `.developer`, `.git`, `.search`,
`.collections`, `.reports`, `.peershare`, `.file-sync`, `.folder-sync`.
**Used by.** Nobody: an application.

### apps/file-sync

**Meaning.** The file-sync application: peers share folders and
keep them in sync, as a configuration of fragments: the files, the explorer, `system.peers`,
`org.statewalker.git`, `org.statewalker.peershare` and `org.statewalker.file-sync`, with its hosts,
its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/machines.ts`
(machines on one HTTPeers mesh, each a Node host), `scripts/run.ts` (`browser`: its layout;
`node`: `scripts/file-sync.ts`, two peers' pages in Chromium on their Node hosts; `serve`;
`screenshots`), `tests/`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`, `system.help`,
`system.peers`, `org.statewalker.git`, `org.statewalker.peershare` (with their sidecars),
`org.statewalker.file-sync`; `httpeers-access`, `httpeers-bridge` (the machines' mesh).
**Used by.** Nobody: an application.

### apps/peershare

**Meaning.** The PeerShare application (sandclaw's PeerShare): the files, the explorer and
`org.statewalker.peershare`, as a configuration of fragments with its hosts, its page (and the
fragment's session origins) and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`: `scripts/peershare.ts`, its scenario in Chromium: two members, a relay, a local proxy,
a Service in a session origin of its own; `serve`), `tests/`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`, `system.help`
(with their sidecars), `org.statewalker.peershare`; `httpeers-share`, `libp2p` (the scenario's
relay and bridge).
**Used by.** Nobody: an application.

### apps/processes

**Meaning.** The processes application (statewalker-fsm's process explorer and debugger as one) and the examples application (the fragment's `examples` library set): the
workbench, `org.statewalker.fsm-process` and (in the processes application) `system.jobs`, whose
Jobs views list each member's runs, as a configuration of fragments with its hosts, its page and
its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`<host>`: `scripts/processes.ts`, the explorer's and debugger's tests through each host's edge
and view hub, and the page by clicks in the browser; `serve`), `tests/` (`processes-app.test.ts`,
`process-examples.test.ts`, `docsite.test.ts`, `fsm-process.test.ts`).
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.l10n`, `system.workbench`, `system.help` (with their sidecars),
`org.statewalker.fsm-process`; `fsm.process` (vendored, its tests).
**Used by.** Nobody: an application.

### apps/sandbox

**Meaning.** The sandbox application: the files, the notes and
`org.statewalker.sandbox` (a script in a random-origin iframe behind the page's broker), as a
configuration of fragments with its hosts, its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`: `scripts/sandbox.ts`, its scenario in Chromium; `serve`), `tests/`.
**Uses.** `core.sdk`, `core.sdk/access`, the three hosts,
`core.shell.browser`, `devkit.app.node`, `system.files`, `system.l10n`,
`system.workbench`, `system.help` (with their sidecars), `org.statewalker.notes`, `.sandbox`.
**Used by.** Nobody: an application.

### apps/template

**Meaning.** The smallest application, to copy: `application.ts` (its id, brand and fragments:
`system.l10n`, `system.workbench`, `system.jobs`, `system.members`, `org.statewalker.hello`),
`catalog.ts`, the hosts' entries, its page, a build, its hosts' runner and scenario, and tests on the in-process host.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `web/cellb-host.ts` (one call to
`serveBrowserHost`), `scripts/build.ts`, `scripts/run.ts` (`<host>`: `scripts/scenario.ts` on
every host; `serve`), `tests/hello.test.ts`.
**Uses.** `core.sdk`, `core.host`, the three hosts, `core.shell.browser`,
`devkit.app.node`, `system.l10n`, `system.workbench`, `system.help`, `system.jobs`, `system.members` (with their
sidecars), `org.statewalker.hello`.
**Used by.** Nobody: copied to start an application.

## 5. Translation sidecars

A sidecar is a fragment of its own (`<host id>.l10n`, `defineSidecar({ of, locales, assets })`),
installed and removed beside its host at run time: one
sidecar per fragment with every language, a `<locale>.json` each, and a language's files in
`assets/<locale>/`. It ships inside its
host's package as the `./l10n` entry, `src/l10n/`: an application lists it from that entry
(`import texts from "@statewalker/fragment.git/l10n"`), and nothing else of the host imports it.
A sidecar for one more language (`<host id>.l10n-<locale>`) stays a package of its own.

| Host fragment | Sidecar | Entry | Languages | Used by |
|---|---|---|---|---|
| `system.l10n` | `system.l10n.l10n` | `@statewalker/system.l10n/l10n` | de, fr, ru | every application |
| `system.workbench` | `system.workbench.l10n` | `@statewalker/system.workbench/l10n` | ar, de, fr, ru | every application |
| `system.jobs` | `system.jobs.l10n` | `@statewalker/system.jobs/l10n` | de, fr, ru | `apps/code-studio`, `apps/notes`, `apps/processes`, `apps/research`, `apps/template` |
| `system.members` | `system.members.l10n` | `@statewalker/system.members/l10n` | de, fr, ru | `apps/research`, `apps/template` |
| `system.help` | `system.help.l10n` | `@statewalker/system.help/l10n` | de, fr, ru | every application |
| `system.files` | `system.files.l10n` | `@statewalker/system.files/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/file-sync`, `apps/files`, `apps/notes`, `apps/peershare`, `apps/research`, `apps/sandbox` |
| `system.explorer` | `system.explorer.l10n` | `@statewalker/system.explorer/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/file-sync`, `apps/files`, `apps/notes`, `apps/peershare`, `apps/research` |
| `system.s3` | `system.s3.l10n` | `@statewalker/system.s3/l10n` | de, fr, ru | `apps/files` |
| `org.statewalker.markdown` | `org.statewalker.markdown.l10n` | `@statewalker/fragment.markdown/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.image` | `org.statewalker.image.l10n` | `@statewalker/fragment.image/l10n` | de, fr, ru | `apps/chat`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.svg` | `org.statewalker.svg.l10n` | `@statewalker/fragment.svg/l10n` | de, fr, ru | `apps/files`, `apps/kitchen-sink` |
| `org.statewalker.compare` | `org.statewalker.compare.l10n` | `@statewalker/fragment.compare/l10n` | de, fr, ru | `apps/code-studio`, `apps/file-sync`, `apps/files` |
| `org.statewalker.office` | `org.statewalker.office.l10n` | `@statewalker/fragment.office/l10n` | de, fr, ru | `apps/chat`, `apps/files`, `apps/research` |
| `org.statewalker.charts` | `org.statewalker.charts.l10n` | `@statewalker/fragment.charts/l10n` | de, fr, ru | `apps/chat`, `apps/notes`, `apps/research` |
| `org.statewalker.collections` | `org.statewalker.collections.l10n` | `@statewalker/fragment.collections/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.reports` | `org.statewalker.reports.l10n` | `@statewalker/fragment.reports/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.summaries` | `org.statewalker.summaries.l10n` | `@statewalker/fragment.summaries/l10n` | de, fr, ru | `apps/chat`, `apps/research` |
| `org.statewalker.extractions` | `org.statewalker.extractions.l10n` | `@statewalker/fragment.extractions/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.floor-plan` | `org.statewalker.floor-plan.l10n` | `@statewalker/fragment.floor-plan/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.drawing` | `org.statewalker.drawing.l10n` | `@statewalker/fragment.drawing/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.map-archives` | `org.statewalker.map-archives.l10n` | `@statewalker/fragment.map-archives/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.geo-layers` | `org.statewalker.geo-layers.l10n` | `@statewalker/fragment.geo-layers/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.maps` | `org.statewalker.maps.l10n` | `@statewalker/fragment.maps/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.pdf` | `org.statewalker.pdf.l10n` | `@statewalker/fragment.pdf/l10n` | de, fr, ru | `apps/chat`, `apps/files`, `apps/notes`, `apps/research` |
| `org.statewalker.image-tools` | `org.statewalker.image-tools.l10n` | `@statewalker/fragment.image-tools/l10n` | de, fr, ru | — |
| `org.statewalker.document-tools` | `org.statewalker.document-tools.l10n` | `@statewalker/fragment.document-tools/l10n` | de, fr, ru | — |
| `org.statewalker.pdf-tools` | `org.statewalker.pdf-tools.l10n` | `@statewalker/fragment.pdf-tools/l10n` | de, fr, ru | — |
| `org.statewalker.ocr` | `org.statewalker.ocr.l10n` | `@statewalker/fragment.ocr/l10n` | de, fr, ru | `apps/chat`, `apps/notes`, `apps/research` |
| `org.statewalker.transcripts` | `org.statewalker.transcripts.l10n` | `@statewalker/fragment.transcripts/l10n` | de, fr, ru | — |
| `org.statewalker.translate` | `org.statewalker.translate.l10n` | `@statewalker/fragment.translate/l10n` | de, fr, ru | — |
| `org.statewalker.web-pages` | `org.statewalker.web-pages.l10n` | `@statewalker/fragment.web-pages/l10n` | de, fr, ru | `apps/chat`, `apps/research` |
| `org.statewalker.notes` | `org.statewalker.notes.l10n` | `@statewalker/fragment.notes/l10n` | fr | `apps/notes`, `apps/sandbox` |
| `org.statewalker.notes-export` | `org.statewalker.notes-export.l10n` | `@statewalker/fragment.notes-export/l10n` | de, fr, ru | `apps/notes` |
| `org.statewalker.chat` | `org.statewalker.chat.l10n` | `@statewalker/fragment.chat/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/research` |
| `org.statewalker.mcp-servers` | `org.statewalker.mcp-servers.l10n` | `@statewalker/fragment.mcp-servers/l10n` | de, fr, ru | `apps/assistant`, `apps/chat`, `apps/code-studio` |
| `org.statewalker.developer` | `org.statewalker.developer.l10n` | `@statewalker/fragment.developer/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.file-sync` | `org.statewalker.file-sync.l10n` | `@statewalker/fragment.file-sync/l10n` | de, fr, ru | `apps/code-studio`, `apps/file-sync` |
| `org.statewalker.folder-sync` | `org.statewalker.folder-sync.l10n` | `@statewalker/fragment.folder-sync/l10n` | de, fr, ru | `apps/code-studio`, `apps/files` |
| `org.statewalker.git` | `org.statewalker.git.l10n` | `@statewalker/fragment.git/l10n` | de, fr, ru | `apps/code-studio`, `apps/file-sync` |
| `org.statewalker.doc-versions` | `org.statewalker.doc-versions.l10n` | `@statewalker/fragment.doc-versions/l10n` | de, fr, ru | `apps/files` |
| `org.statewalker.search` | `org.statewalker.search.l10n` | `@statewalker/fragment.search/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio`, `apps/notes`, `apps/research` |
| `org.statewalker.sites` | `org.statewalker.sites.l10n` | `@statewalker/fragment.sites/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio` |
| `org.statewalker.sql-pages` | `org.statewalker.sql-pages.l10n` | `@statewalker/fragment.sql-pages/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.sql-tables` | `org.statewalker.sql-tables.l10n` | `@statewalker/fragment.sql-tables/l10n` | de, fr, ru | `apps/kitchen-sink` |
| `org.statewalker.typescript` | `org.statewalker.typescript.l10n` | `@statewalker/fragment.typescript/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build` | `org.statewalker.build.l10n` | `@statewalker/fragment.build/l10n` | de, fr, ru | `apps/code-studio`, `apps/research` |
| `org.statewalker.build-astro` | `org.statewalker.build-astro.l10n` | `@statewalker/fragment.build-astro/l10n` | de, fr, ru | no application yet |
| `org.statewalker.build-bundle` | `org.statewalker.build-bundle.l10n` | `@statewalker/fragment.build-bundle/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-fragment` | `org.statewalker.build-fragment.l10n` | `@statewalker/fragment.build-fragment/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-modules` | `org.statewalker.build-modules.l10n` | `@statewalker/fragment.build-modules/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-tests` | `org.statewalker.build-tests.l10n` | `@statewalker/fragment.build-tests/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-notebooks` | `org.statewalker.build-notebooks.l10n` | `@statewalker/fragment.build-notebooks/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.preview` | `org.statewalker.preview.l10n` | `@statewalker/fragment.preview/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.workers` | `org.statewalker.workers.l10n` | `@statewalker/fragment.workers/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.deploy` | `org.statewalker.deploy.l10n` | `@statewalker/fragment.deploy/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.scripts` | `org.statewalker.scripts.l10n` | `@statewalker/fragment.scripts/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.matrix` | `org.statewalker.matrix.l10n` | `@statewalker/fragment.matrix/l10n` | de, fr, ru | no application yet |
| `org.statewalker.wiki` | `org.statewalker.wiki.l10n` | `@statewalker/fragment.wiki/l10n` | de, fr, ru | `apps/chat`, `apps/code-studio` |
| `org.statewalker.peershare` | `org.statewalker.peershare.l10n` | `@statewalker/fragment.peershare/l10n` | de, fr, ru | `apps/code-studio`, `apps/file-sync`, `apps/peershare` |
| `org.statewalker.fsm-process` | `org.statewalker.fsm-process.l10n` | `@statewalker/fragment.fsm-process/l10n` | de, fr, ru | `apps/processes` |

## 6. The repository's own checks

`tests/` at the root holds what spans modules: `architecture.test.ts` (the layouts, names,
README template, the core list and its boundary, keys), `retired.test.ts` (deleted packages stay
gone), `no-react-in-packages.test.ts`, `release-coverage.test.ts`. `scripts/repo-map.mjs` writes
the README's module map, which the architecture test checks.
