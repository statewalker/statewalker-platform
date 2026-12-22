# The platform's modules

What each package, fragment and application of this repository means, what it provides and
requires, how it is used (its entry points), and who uses it. The users are read from the code:
the `package.json` dependencies and the `import`s of every module's sources, tests, scripts and
pages, not guessed. `tests/modules-doc.test.ts` checks that it names every module, and no module that does not exist. "(tests)" marks a user that imports it only in tests. Translation sidecars
are counted apart (§5): each ships inside its host fragment's package.

The README of each module holds the detail, in one template ([module-readme.md](module-readme.md):
what it is for, Provides, Requires, Use, Test and Layer); this page is the map between them. The design
analysis of these modules, and the changes it led to, is statewalker-root's
`subjects/platform/research/platform-module-design.md` (statewalker/statewalker-root#851).

## 1. How the modules fit

```
   apps/<name>: files, notes, chat, assistant, sandbox,      (applications: each a catalog of
   peershare, processes, template                            fragments, its hosts, a page, tests)
                  │        │              │
   devkit.app-shell.node   │ build, serve, the hosts' runs   (tooling, never loaded at run time)
                  │        │              │
  fragments ── system.files, system.explorer, system.s3, system.peers, org.statewalker.* (features)
                  │
             system.workbench ── system.l10n                 (core fragments every app runs)
                  │
  page:  core.workbench.view-shadcn ── core.ui.view-shadcn        (React renderer and its kit)
             core.page.browser                                (the page's runtime)
  hosts: core.host.node   core.host.workerd   core.host.browser   (one host seam per runtime)
             core.edge-peers                                  (HTTPeers transport)
             core.app-runtime: ./edge                         (HTTP/MCP entry)
                     .        (cells, RPC, view hub)
                   ./access                                   (rights)
             core.kernel                                      (porcelain, fragment format, views, client halves)
```

An application is a list of fragments (`Application`) in a catalog, with its brand, setting
defaults and initial layout (the views its page opens, `LayoutView`). A host (`core.host.node` in a
process, `core.host.workerd` on workerd, Cloudflare and CellB on Node, `core.host.browser` in the
page's worker) runs the app runtime's cells
(`core.app-runtime`) behind the edge (`core.app-runtime/edge`), which checks tokens
(`core.app-runtime/access`). Each
fragment declares its contributions with the kernel (`core.kernel`) and its views with its A2UI
entry (`core.kernel/a2ui`); its server half runs in its fragment instance, its client half in the page. The
page (`core.workbench.view-shadcn` over `core.page.browser`) draws what the runtime's view hub
sends. `devkit.app-shell.node` bundles all of this.

Everything of an app runtime is under its one prefix, `/runtimes/<user>/<name>/`, on every host
(statewalker/statewalker-root#834): its JSON API (`api/<method>`), `content`, `attach`, the
WebSockets (`ws/runtime|events|storage`), `mcp`, the commands exposed to HTTP (`commands/<id>`)
and their declared routes (`http/<fragment>/<path>`), the forwarded fetch to a server half
(`fragments/<id>/<path>`) and its OpenAPI document (`.well-known/openapi.json`); the host
describes itself at `/.well-known/host.json`. The edge checks the token once at the prefix, and
the runtime's authorizer and path rules decide each call. The old routes (`/api/runtime/…`,
`/ws/<kind>/<name>`, `/mcp/<user>/<name>`) are aliases for one release. A runtime with
`system.peers` is reachable from the peers it admits, at `/peers/<peerId>/runtimes/<user>/<name>/…`
on their side; only the HTTP routes cross.

## 2. Libraries (`packages/`)

### core.kernel

**Meaning.** The platform's model: the porcelain (Workspace, Mount, Project, Resource, resource views,
the adapter registry, typed tokens), the fragment format (`defineFragment` and its
contributions), how a fragment describes its views (A2UI) and the contract of its client half.
Every other module is written against it. It imports no runtime, host or React.

**Provides.** `.`: the fragment format (`defineFragment`, `defineSidecar`, `defineServer`,
`command`, `provide`, `menu`, `setting`, `settingsGroup`, `messages`, `viewType`) and its checks;
tokens and keys (`commandToken`, `adapterToken`, `viewToken`, `toolName`); `Registry`,
`Workspace`, URIs, JSON Schema `validate`, base64; the catalog (`newCatalog`, `applicationOf`);
the app runtime's API tokens (`Settings`, `Vault`, `Content`, `Views`, `Access`, `PageFiles`,
`Peers`); a command's declared route (`HttpRoute`, `isHttpPath`, `matchHttpPath`) and a server
half's `fetch` (`ServerFetch`, `ForwardedRequest`, `ForwardedResponse`);
a client's attach (`attachWorkspace`, `snapshotOf`, `proxyCommand`). `./views`: the view-object
types (`View`, `ViewType`, `ActionContext`, `ViewRef`). `./a2ui`: the A2UI message builders
(`text`, `row`, `column`, `divider`, `list`, `field`, `button`, `image`, `act`, `bind`), their
types, and the shared `Editor` view (`editorRef`, `editorHead`, `watchesOwn`). `./client`: the
client half's contract (`ClientModule`, `ClientRenderer`, `ClientContext`, `InstanceContext`,
`NarrowedLink`, `SurfaceInfo`, `PageItem`) and `draftText`. `./a2ui` and `./client` were a
package of their own until statewalker/statewalker-root#851.
**Requires.** `webrun-files` (the `FilesApi` type), `webrun-views`.

**Used by.** `.`: every other core package but the edge-peers;
every fragment and sidecar; every application. `./views`: `core.app-runtime`, the fragments with views of
their own (`system.files`, `system.explorer`, `org.statewalker.fsm-process`, `.image`,
`.markdown`, `.pdf`, `.portable-text`). `./a2ui` and `./client`: `core.app-runtime`,
`core.page.browser`, `core.workbench.view-shadcn`; the fragments with views (`system.files`,
`system.explorer`, `system.s3`, and every `org.statewalker.*` but `javascript` and
`planner`); `apps/files` and `apps/notes` (tests).

### core.app-runtime

**Meaning.** The app runtime itself: the runtime, fragment-instance and profile cells (Durable
Objects on every host), the RPC each cell kind answers, the view hub, and the adapters the
runtime provides (settings, vault store, access, page files), the kv store and the files-backend
registry; the rights of the platform (`./access`) and its one HTTP and MCP entry (`./edge`). It
holds no host code. `./access` and `./edge` were the packages core.access and core.edge until
statewalker/statewalker-root#948; `tests/layering.test.ts` keeps the layering their boundaries
kept: `./access` imports nothing of the package, `./edge` imports `./access` and the main entry
only, and nothing else imports `./edge`.

**Provides.** `.`: `RuntimeCell`, `FragmentCell`, `ProfileCell`, `Env`; `dispatch`, `METHODS`,
`isKind`, `isPublic`, `runtimePrefix`, `runtimeRoute`, `apiPath`, `contentPath`,
`connectionPath`, `connectionOf`; `RuntimeViews`,
`registerFilesBackend`, `filesBackends`, `openFiles`, `registerFilesWatcher`, `filesWatchers`,
`watchFiles`, `PageFilesHub`, `sqlKv`, `dropTables`.
`./page`: the page's end of its storage connection (`servePageFiles`, `socketPort`,
`VaultResponder`). `./testing`: `Subscriber`, a test client of the view hub.
`./access`: Biscuit session tokens minted at the edge, narrowed by their holders, and the
authorizer that decides one request in the app runtime; roles, teams and path rules
(`issueToken`, `attenuate`, `bearer`, `verifyToken`, `revocationId`, `authorize`,
`authorizeProfileWrite`, `levelOf`, `roleOf`, `memberLevel`, `pathAccess`, `redact`, `hex`).
`./edge`: `edge(request, env, peer?)`, its one function: sign-in (the development issuer), the
token check, and everything of a runtime under its prefix `/runtimes/<user>/<name>/` (the public
methods, the content route, the WebSocket upgrades, the MCP server, the HTTP-exposed commands and
declared routes, the forwarded fetch to server halves, the runtime's OpenAPI document), and the
host's `/.well-known/host.json`; over a peer, only the HTTP routes under a prefix cross. Its MCP
server is internal and speaks MCP 2026-07-28 (stateless: `server/discover`, `tools/list`,
`tools/call`); a tool's questions (`ask-user`, an approval under Ask) reach a client that takes
elicitations as input requests (statewalker/statewalker-root#921). `./edge/peer`: a proven peer on
a Worker host (`attestPeer`, `attestedPeer`).
**Requires.** `core.kernel`; `db-sqlite-do`, `webrun-files`, `webrun-files-rpc`,
`webrun-files-sqlite`, `webrun-views`; `webrun-biscuit` (`./access`).

**Used by.** `.`: the three hosts, `core.page.browser`, `devkit.app-shell.node`,
`system.s3` (`registerFilesBackend` in `./backend`), every application. `./page`:
`core.page.browser`, `apps/files` (its scenario). `./testing`: the applications' tests,
`devkit.app-shell.node` (`./hosts`). `./access`: the three hosts (the gateway's keys),
`core.page.browser` (`attenuate` for a narrowed link), `system.files` (path access),
`system.agents`, the fragments that check a caller's rights, `org.statewalker.sandbox` (tests),
`apps/files` and `apps/sandbox` (tests). `./edge`: `core.host.node` (`localHost().fetch`) and
`core.host.workerd` (the runtime Worker's `fetch`); `core.edge-peers` takes it as a function
argument. `./edge/peer`: `system.peers`.

### core.edge-peers

**Meaning.** The platform across HTTPeers: a host serves its edge to a mesh's members, and a
peer's fetch reaches another peer's platform. Not core: a feature library, the transport of the
`system.peers` fragment (statewalker/statewalker-root#834), whose `./host` re-exports it.

**Provides.** `servePlatform({ link, issuer, edge })`, `peersFetch({ link, membership })`.
**Requires.** `httpeers-core`, `httpeers-bridge`, `httpeers-access`; an edge function.

**Used by.** `system.peers` (`./host`); through it, `apps/files` (tests:
`tests/peers.test.ts`).

### core.host.node

**Meaning.** The in-process host on Node: the app runtime's Durable Objects on CellB in one
process (statewalker/statewalker-root#878), their storage in memory or in a data directory, for
development servers and tests.

**Provides.** `.`: `localHost(catalog, { debug, data, env })` with `fetch`, `login`, `connect`,
`connectWith`, `api`, `sleep`, `alarms`, `runAlarms`, `disk`, `close`. `./backends`: registers the `node` files
backend and its watcher (`fs.watch`, recursive). `./testing`: `testApplication`, a fragment's test
application (its fragments only, driven through the edge), which the fragments' own tests run on.
**Requires.** `core.app-runtime` (with `./edge` and `./access`), `core.kernel`; `cellb`,
`db-sqlite-do` (its types), `webrun-files-node`, `webrun-biscuit`.

**Used by.** Every application: its `src/hosts/entry-node.ts` (`./backends`) and its tests
(`localHost`); `devkit.app-shell.node` (`./hosts`: the node host and the page for a person).

### core.host.workerd

**Meaning.** The Worker hosts (workerd, CellB on Node and in the browser, Cloudflare): the app
runtime's Worker with its three Durable Object classes and the edge as its fetch, one fragment's
Worker on Cloudflare, the config `workerd serve` runs a Worker from (workerd's Workflows engine
for its Workflows, statewalker/statewalker-root#877), and the deployment's wrangler configurations
generated from the catalog (a fragment's Workflows in its Worker).

**Provides.** `.`: `workerdConfig`, `checkWorkflows`, `RUNTIME_DURABLE_OBJECTS`, `cloudflareConfig`, `fragmentsOverServices`, `fragmentBinding`, `workerNameOf`,
`runtimeOf`, `cellEnv`, `FRAGMENT_ENTRYPOINT`. `./worker`: `runtimeWorker(catalog)`,
`fragmentWorker(fragment)`.
**Requires.** `core.app-runtime` (with `./edge` and `./access`), `core.kernel`; `db-sqlite-do`;
`cloudflare:workers` for `./worker`.

**Used by.** `./worker`: every application's `src/hosts/entry-workerd.ts`, `devkit.app-shell.node` (the
fragment Workers it builds). `.`: `devkit.app-shell.node` (`cloudflareConfig`),
`apps/files` (tests).

### core.host.browser

**Meaning.** The browser host: CellB in the page's Dedicated Worker running the application's
Worker, the `opfs` and `local` files backends, and the store of folders the user picked
(`folderHandles` in IndexedDB), shared by the page and the worker. Like the other hosts, an
application starts it with one call.

**Provides.** `./worker`: `serveBrowserHost({ name })` (its OPFS pool `<name>`, its files
`<name>-files`; it answers the page's requests and relays its connections), `storageOf`. `.`:
`folderHandles`. `./backends`: registers `opfs` and `local`, watched with `FileSystemObserver` where the browser has it.
**Requires.** `core.app-runtime` (with `./access`), `webrun-files-browser`, `webrun-biscuit`; for
`./worker` `cellb` and `@sqlite.org/sqlite-wasm`; a browser or Dedicated Worker.

**Used by.** `./worker`: every application's `web/cellb-host.ts`. `.`: `core.page.browser`,
`core.workbench.view-shadcn`, `system.explorer` (client half). `./backends`: every
application's `src/hosts/entry-browser.ts`.

### core.page.browser

**Meaning.** The page's runtime without React: how a page reaches its app runtime on each host,
the storages it holds and serves to the runtime, its page actions, narrowed links, and the vault's
client half.

**Provides.** `.`: `configurePage`, `call`, `rt`, `run`, `content`, `connect`, `narrow`,
`servePageStorages`, `pageStorages`, `grantFolder`, `runPageItem`, the vault (`createVault`,
`unlockVault`, `seal`, `unseal`, `vaultAgent`, `pageVault`, `vaultPrompts`, passkeys). `./vault`:
the vault alone, WebCrypto only.
**Requires.** `core.app-runtime/page`, `core.app-runtime/access`, `core.kernel`,
`core.host.browser`, `webrun-files-browser`; it names `system.workbench` (notifications), the one
fragment the page may name (ADR minimal-core, amendment).

**Used by.** `.`: `core.workbench.view-shadcn`, `system.explorer` (client half). `./vault`:
`apps/files` (a script and tests), `apps/notes` (its scenario).

### core.workbench.view-shadcn

**Meaning.** The platform's page: the workbench chrome (menu, status and activity bars, dialogs,
notifications, settings, the vault's prompt), DockView or the phone stack, and the components
client halves give, drawn with `webrun-views-react` and shadcn/ui.

**Provides.** `startPage(options)` (it applies the running application's brand: title, logo,
favicon, tokens and fonts, and it opens the application's initial `layout`, both from the runtime's `describe`), `pageRegistry`, `configurePage`, and what client halves draw
with: `useT`, `useModel`, `runOn`, `useContextMenu`, `MenuItem`, `useDrop`, `DRAG_TYPE`,
`dragProps`, `useNarrow`, `useCoarse`. `./styles.css`: the page's styles (shadcn/ui's tokens,
DockView themed with them, the editors' syntax colours), which an application's `web/styles.css`
imports.
**Requires.** `core.page.browser`, `core.host.browser`, `core.kernel`,
`system.workbench` (the surfaces it draws), `core.ui.view-shadcn`, `webrun-views(-react)`,
`dockview-react`, React.

**Used by.** Every application's `web/main.tsx` (`startPage`) and `web/styles.css` (`./styles.css`); the client halves of `system.explorer`,
`org.statewalker.notes`, `org.statewalker.sandbox` and `org.statewalker.fsm-process` (the
hooks).

### core.ui.view-shadcn

**Meaning.** The shadcn/ui kit: primitives and `cn()`, one copy for the renderer and the client
halves. Published under its former name (`@statewalker/ui.view.shadcn`) up to 0.1.5, renamed by statewalker/statewalker-root#950.

**Provides.** `.`: the components; `./styles`: the tokens' CSS.
**Requires.** Radix, `class-variance-authority`, `tailwind-merge`, `lucide-react`; React as a peer.

**Used by.** `core.workbench.view-shadcn`; the client halves of `system.explorer`,
`org.statewalker.notes`, `.portable-text`, `.sandbox`, `.fsm-process` (its `Table` and `Alert`), `.git` (its history panel);
every application (styles).

### devkit.app-shell.node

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
**Requires.** `core.kernel`, `core.app-runtime` (with `./access`), `core.host.workerd`,
`core.host.node`; `cellb`, `rolldown`, `webrun-biscuit`, `playwright-core`,
`@aws-sdk/client-s3`; Node.

**Used by.** Every application's `scripts/` (build, run, its part of the scenario) and tests.

## 3. Fragments (`fragments/`)

Every fragment exports `.` (its `defineFragment`) and `./api` (its id and contract); the
applications list `.` in their catalog. "Requires" names the fragments and runtime tokens it needs.

### Core fragments (`system.*`, shipped with the platform)

| Fragment | Meaning | Provides (to other modules) | Requires | Used by |
|---|---|---|---|---|
| `system.l10n` | The runtime's language and the `L10n` adapter that translates every fragment's keys from the bundles fragments and sidecars contribute. | `L10n`, `LOCALE_SETTING`, `DEFAULT_LOCALE` (`./api`) | `Settings` | `./api`: `system.workbench`, `system.files`, `system.explorer`, `system.s3` and 9 `org.statewalker.*`; `.`: both apps |
| `system.workbench` | The workbench and settings view objects; dialogs and notifications through the `Workbench` adapter; theme and language picker; the status and activity bars. No client half: the page draws it. | `Workbench`, `WORKBENCH_VIEW`, `SETTINGS_VIEW`, `STATUSBAR`, `ACTIVITYBAR` (`./api`) | `system.l10n`; `Views`, `Settings` | `./api`: `core.workbench.view-shadcn`, `system.files`, `system.explorer`, `system.s3`, `org.statewalker.assistant`, `.notes`, `.sandbox`; `.`: both apps |
| `system.files` | The storage behind resources (a `FilesApi` per project, served from its instance), every files command, the `Text` view and the fallback text editor (its client half); the project change stream (runtime writes, hosts' watchers, scans); projects found by `.project/manifest.json`, their natures (contributed by fragments as detectors) and their settings scope; `./code-editor` is CodeMirror for other client halves. | `ProjectFiles`, `FileContent`, `FileSelection`, `Text`, `OpenResource`, `ProjectChanges`, `Nature` (`./api`); the kernel's `Projects` adapter; `./code-editor` | `system.l10n`, `system.workbench`, `core.app-runtime/access`; `Settings`, `Views` | `./api`: `system.explorer`, `system.s3`, `org.statewalker.image`, `.javascript`, `.markdown`, `.pdf`, `.portable-text`; `./code-editor`: `org.statewalker.markdown`, `.notes`; `.`: `apps/files`, `apps/notes`, `apps/chat`, `apps/peershare`, `apps/sandbox` |
| `system.explorer` | The projects' files as tree view objects, file panels, properties and the mounts table, with their menus and keys; its client half draws them. | `FileSelection` (an adapter of `system.files`), `TITLE_MENU` (`./api`) | `system.files`, `system.workbench`, `system.l10n`; client half: `core.workbench.view-shadcn`, `core.page.browser`, `core.host.browser`, `core.ui.view-shadcn` | `./api`: `system.s3`; `.`: `apps/files`, `apps/notes`, `apps/chat`, `apps/peershare` |
| `system.peers` | Which peers of an HTTPeers mesh may reach a runtime: the `Peers` adapter from a list its own instance keeps (peer ids, or `*`), and the admin commands that change it; `./host` is the HTTPeers transport. | `Expose`, `Unexpose`, `ListPeers`, `ANY_PEER` (`./api`); `./host` | `core.edge-peers` | `./api` and `./host`: `apps/files` (tests); `.`: `apps/files` (offered to add) |
| `system.s3` | S3 buckets mounted as projects' files: the connections, their page and dialog; `./backend` is the `s3` files backend; `./client`, its client half, also carries the old apps/files' data in a browser into the files application (`migrateFilesAppData`). | `./backend`, `./client` | `system.files`, `system.explorer`, `system.workbench`, `system.l10n`, `core.app-runtime` | `./backend`: `apps/files`' `src/hosts/backends.ts`; `.`: `apps/files` |
| `system.jobs` | The app runtime's jobs (fragments' Workflows started through `ctx.jobs`, indexed by the runtime's `Jobs` adapter) for people, agents and MCP: list, follow (progress, the log from a stamp, the result) and cancel, as the caller (the starter or an admin; an agent cancels only its own), with the jobs fragments provide as their own (`Jobs.provide`: the FSM process runs); a Jobs list and a job view per member, drawn by its client half with the shadcn kit; the starter notified when a job ends. | `ListJobs`, `GetJob`, `CancelJob`, `ShowJobs`, `OpenJob` (`./api`) | `system.l10n`, `system.workbench` (`Workbench`); `Jobs`, `Views`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `./api`: `org.statewalker.notes-export`; `.`: `apps/template`, `apps/notes`, `apps/processes` |
| `system.agents` | statewalker-ai's agent harness (Flue's loop, pi-ai's model connectors) in the application's own Worker: its six Durable Object classes declared by module (`./objects`, imported by the Worker only), an embedding host giving it the runtime's members (one harness workspace each), their projects under the path rules for agents, and the owner's model (her own settings) and key (her vault); the `Agents` adapter runs a member's turns, read as they come. "unavailable" on plain Node. | `Agents`, `GetAgentsStatus`, `SetProviderKey`, `ClearProviderKey` (`./api`); `./objects` | `system.files` (`ProjectFiles`), `core.app-runtime/access`, `@statewalker/ai-host-do`; `Settings`, `Vault` | `./api`: `org.statewalker.assistant` |

### Our fragments (`org.statewalker.*`)

| Fragment | Meaning | Provides (to other modules) | Requires | Used by |
|---|---|---|---|---|
| `org.statewalker.hello` | The template's fragment, to copy: a view, a command for people, agents and MCP, a setting, a server half that counts. | — | `system.l10n`; `Views` | `apps/template` |
| `org.statewalker.notes` | Quick notes kept in its instance, the notes view, commands for people, agents and MCP; its client half writes a note in CodeMirror. | `Notes`, `NoteActions` (`./api`) | `system.l10n`, `system.workbench`, `system.files/code-editor`, `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `./api`: `org.statewalker.notes-export`; `.`: `apps/notes`, `apps/sandbox` |
| `org.statewalker.notes-export` | An Export action on the notes view (the `NoteActions` point), exports kept in its instance, an Exports view; `export-slowly` exports as a job of the caller's, a batch per step of its Workflow "export", followed and cancelled through `system.jobs` (statewalker-root#881). | — | `org.statewalker.notes`, `system.l10n`, `system.jobs` (`./api`: `OpenJob`); `Jobs`, `Views` | `apps/notes` (offered to add, no application lists it) |
| `org.statewalker.markdown` | Markdown resources: the `Html` view, `Outline`, recent notes, and the editor (CodeMirror beside a preview) as its client half. | `Outline`, `RecentNotes` (`./api`), `./client` | `system.files`, `system.l10n` | `apps/files`, `apps/notes`, `apps/chat` |
| `org.statewalker.portable-text` | A Markdown file edited as rich text (Portable Text), beside the Markdown editor. | — | `system.files`, `system.l10n`, `core.ui.view-shadcn` | `apps/files` |
| `org.statewalker.image` | Image resources: `MetaView`, `ThumbView` and a viewer. | `MetaView`, `ThumbView` (`./api`) | `system.files`, `system.l10n` | `apps/files` |
| `org.statewalker.javascript` | JavaScript and TypeScript sources as views: syntax tree, source without types, minified, an outline as Markdown. | the views (`./api`) | `system.files` | `apps/files` |
| `org.statewalker.pdf` | PDF resources in an EmbedPDF viewer, its client half. | — | `system.files` | `apps/files`, `apps/notes`, `apps/chat` |
| `org.statewalker.assistant` | Agent sessions on statewalker-ai's harness through `system.agents` (on plain Node, or before the owner chose a model, a turn says why), whose tools are the commands fragments expose to agents, under an Allow/Ask/Block policy; the Chat view; the `AgentRunHooks` (before an agent run's first tool call), the `AgentContext` and `AgentPlugin` points; `RunTurn`, a turn of a session another fragment keeps. | `AgentContext`, `AgentPlugin`, `RunTurn` (`./api`) | `system.workbench`, `system.l10n`, `system.agents` (`./api`) | `./api`: `org.statewalker.todos`, `.planner`, `.chat`; `.`: `apps/assistant`, `apps/chat` |
| `org.statewalker.planner` | An agent plugin only: instructions, a skill and an agent that join every assistant session. | — | `org.statewalker.assistant/api` | `apps/assistant` |
| `org.statewalker.todos` | The user's todo list in its instance; agents list and add; an `AgentContext`. | — | `org.statewalker.assistant/api`, `system.l10n` | `apps/assistant` |
| `org.statewalker.tally` | A count its server half keeps, with +1 and Reset. | — | `system.l10n` | `apps/assistant` |
| `org.statewalker.sandbox` | Unreviewed code in an iframe on a random origin with its own CellB runtime, reaching the system only through a broker in the page under a narrowed token. | `./grant` | `system.workbench`, `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `apps/sandbox` |
| `org.statewalker.chat` | Many agent sessions (sandclaw's chat-mini), each turn run through the assistant's `RunTurn`; a Sessions view and a view per session, drawn by its client half with the shadcn kit. | — | `org.statewalker.assistant/api`, `system.l10n`; `Views`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `apps/chat` |
| `org.statewalker.wiki` | Every top-level folder of a project is a wiki: the sections of its Markdown and text files, in the search fragment's index (`org.statewalker.search`). Search ranks them (BM25, FTS5) and cites `[[/<path>#<section>]]`. `ask` answers from them through `system.agents`' `Model`, the owner's model (or quotes them), keeping only verified citations, and answers and reports are saved as frozen snapshots. Search, ask and the list of wikis are agents' and MCP's reads, and an agent plugin points sessions at them. A change to a wiki's pages re-indexes it in the background as a job of the runtime's own (its Workflow `reindex`, seen by admins), which its runtime half starts from the change stream. The wiki viewer (answers with citation chips, cited sections, saved answers and reports) is its client half. | — | `org.statewalker.search/api` (`Search`, `Status`, `Reindex`, `GetBlock`), `system.files` (`ProjectFiles`, `ProjectChanges`, `OpenResource`), `system.l10n`, `org.statewalker.assistant/api` (`AgentPlugin`), `system.agents/api` (`Model`); `Views`, `Jobs`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `apps/chat` |
| `org.statewalker.peershare` | Local HTTP services shared with invited Guests (sandclaw's PeerShare): each member's Sharer (a name and the Services, `bridged` or `direct` by httpeers-share's target rules) in its instance, commands for people only, a Sharer view and a Guest view whose data models give the page the Services, the relay and the Invite page. The mesh runs in the page (`client/mesh/`): the Sharer is the hub of its own mesh, Guests join with one-time Invites, and Services are served and probed through the local proxy or directly. Its client half draws the Sharer and the Guest with the shadcn kit; a Guest opens each Service in a session origin of its own, served by the session shell (`shell/`, built into its assets): `ps-<name>.localhost` on the loopback, a deployment's zone elsewhere. | — | `system.l10n`; `Views`; `@statewalker/httpeers-share`, `-hub`, `-member`, `-libp2p`, `-access`, `-core`, `webrun-http-browser`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `apps/peershare` |
| `org.statewalker.fsm-process` | The FSM process explorer's surfaces as views per principal (the library, a Start form, the runs, a run whose requests are answered or declined, cancelled or terminated) and the debugger's panels, each a view (an owner's; statewalker/statewalker-root#786), drawn by its client half with the shadcn kit, on statewalker-fsm's engine in its instance (its storage, its alarm, its lock; statewalker/statewalker-root#785); its runs listed, followed and cancelled in the Jobs views (a `JobSource` from its `start`; statewalker/statewalker-root#885). | — | `system.l10n`; `L10n`, `Views`, `Jobs` (where the runtime has it); `fsm.process` (vendored); client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `apps/processes` |
| `org.statewalker.git` | A project's history in its own `.git` on webrun-vcs, interoperable with the git CLI (a mount, or a project folder by its URI; the git nature): status, diff, commit, log, branches, switch, restore, remotes, push and pull (smart HTTP, HTTPeers) for people, agents and MCP; `.git` reached as the caller may, hidden from agents by its default rule; checkpoints of every project before an agent runs (`AgentRunHooks`), in a hidden repository of its instance, and their restore; a history view per member and project, drawn by its client half with the shadcn kit. | `GitMesh` (`./api`, for HTTPeers remotes) | `system.files` (`ProjectFiles`, `ProjectsOf`, `ProjectChanges`, `Nature`), `system.l10n`, `org.statewalker.assistant` (`AgentRunHooks`); `Views`; `@statewalker/vcs-commands`, `vcs-store-files`, `vcs-transport`, `vcs-transport-httpeers`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | its test application (`tests/app.ts`) |
| `org.statewalker.doc-versions` | Versioned documents: a document (.docx, .xlsx, .pptx, .odt, .ods, .odp) taken apart into its ZIP parts, each version a commit of them in a hidden bare repository of its instance (git's own layout on webrun-vcs, never the project's `.git`); versions saved (by hand, and by the change stream for a document that has some), listed, compared part by part (one part's unified diff), reconstructed, downloaded and restored, for people, agents and MCP, filtered per caller down to each part; a versions view per member and document, drawn by its client half with the shadcn kit. | `DocumentFormat` (`./api`: a format another fragment adds) | `system.files` (`ProjectFiles`, `FileContent`, `ProjectChanges`, `FileSelection`), `system.l10n`; `Views`; `@statewalker/vcs-commands`, `vcs-core`, `vcs-store-files`, `vcs-utils`; `fflate`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | its test application (`tests/app.ts`) |
| `org.statewalker.file-sync` | A project shared with one peer of an HTTPeers mesh and kept in sync by git (commit, pull with a merge, push; conflicts left for a person): shares the owner makes, each bound to its peer and to a grant narrowed to the serve commands, which answer git's smart HTTP for that share only; joins kept with their grant in its instance; a Sync view per member (A2UI). | `GitMesh` (for `org.statewalker.git`), `./host` (`joinMesh`, `peersMeshLink`) | `org.statewalker.git` (its commands, `./repo`), `system.files`, `system.peers`, `system.l10n`; `Views`; `core.app-runtime/access`; `@statewalker/vcs-commands`, `vcs-store-files`, `vcs-transport` | `apps/file-sync` |
| `org.statewalker.search` | Full-text search of the projects' files on statewalker-search's SQLite indexer (FTS5) in its instance's own SQL storage: one index per project (and per mount for its files outside projects), scanned when first used, fed by the change stream in between, filtered per caller at query time (`access.check`, agents included). `search` and `status` are agents' and MCP's reads; `reindex` and `block` serve the views and the wiki; a search view per member, drawn by its client half with the shadcn kit. No symbol index. | — | `system.files` (`ProjectFiles`, `ProjectChanges`, `OpenResource`), `system.l10n`; `Views`, `Projects`; `@statewalker/indexer-sqlite`, `indexer-fulltext`, `@statewalker/db-sqlite-do`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `org.statewalker.wiki`; `apps/chat` |
| `org.statewalker.typescript` | TypeScript's language service (TypeScript's JavaScript API, `typescript-js` 6.x) over a project's code as the caller sees it: a file's project is the folder with `.project/manifest.json` above it, else its mount; its files re-read when the change stream moves, each caller's service holding only what their path rules let them read (agents included), a hidden file refused as a missing one. Symbols, diagnostics, quick info and definitions are agents' and MCP's reads; completions are an editor's. The TypeScript editor (CodeMirror with completions, problems, hover and go-to-definition through those commands) is its client half. The code studio's symbol source: there is no symbol index. | `./libs` (`useTypeScriptLibs`, `fetchLibs`), `./node` (`nodeLibs`) | `system.files` (`FileContent`, `ProjectFiles`, `ProjectChanges`, `OpenResource`, `./code-editor`), `system.l10n`; `Access`, `Projects`; `typescript-js`, `@codemirror/autocomplete`, `@codemirror/lint` | `apps/code-studio` |
| `org.statewalker.build` | The build system builder fragments contribute to (the projects ADR's decision 11): a `Builder` per build kind, run on webrun-builder (incremental, resumable), triggered by the change stream (`ProjectChanges`), as the runtime's own work; each builder's state in its own instance (`./builder`: `stateServer`, `instanceStorage`), output to the manifest's output folder (`outputFolder`); build, status, problems and clean for people, agents and MCP, filtered per caller; a Problems view per member and a status-bar item, failures and recoveries notified; each build a job (its Workflow `build`, one step per task, its steps in the runtime through `Fragment.steps`), so it resumes after a host restart, shows in the Jobs views and Clean cancels it. | `Builder`, `outputFolder` (`./api`); `./builder` for builder fragments | `system.files` (`ProjectFiles`, `ProjectChanges`), `core.kernel` (`Projects`, `Jobs`), `system.l10n`, `system.workbench` (`Workbench`, `STATUSBAR`); `Views`; `@statewalker/webrun-builder`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | `org.statewalker.build-bundle`, `org.statewalker.build-modules`, `org.statewalker.preview`; its test application (`tests/app.ts`) |
| `org.statewalker.build-astro` | A builder of Astro sites: cellb.dev's astro-builder (vendored, MIT) builds an Astro project into Astro's Cloudflare output (`wrangler.json`, `server/entry.mjs`, `client/`) on esbuild-wasm and compiler-rs WebAssembly, built again when a file it read changes, a failure as a problem with the last good site kept; in a Worker its host's Worker Loader loads (`bindings: { loader: true }`, `ctx.loader`: workerd, Cloudflare, CellB), where the project's code reaches none of the host's bindings, else, on a host that trusts its projects' writers (`./trust`), in its own realm (Node, a cross-origin isolated browser page), refused with a problem elsewhere; the nature of a project with an `astro.config.*`. | — | `org.statewalker.build` (`Builder`, `./builder`), `org.statewalker.build-bundle` (`./esbuild`), `system.files` (`Nature`); `@statewalker/webrun-bundler`, `@statewalker/webrun-modules`, `esbuild-wasm`, `@napi-rs/wasm-runtime` | its test application (`tests/app.ts`) |
| `org.statewalker.build-bundle` | A builder of server bundles: a project's entry bundled with its imports by webrun-bundler on esbuild-wasm into the output folder, built again when a file it read changes, esbuild's errors and warnings as problems; the nature of a Worker project (`wrangler.json(c)`, `wrangler.toml`). | `./esbuild` (`useEsbuild`, `esbuildFrom`: how a host gives it esbuild) | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/webrun-bundler`, `esbuild-wasm` | its test application (`tests/app.ts`) |
| `org.statewalker.build-modules` | A builder of client modules: each TypeScript, JSX or JavaScript source transformed on its own by webrun-modules into a browser's ES module (relative imports to `.js`, packages to a CDN or bare), other files copied; syntax errors as problems; the nature of a web page (`index.html`). | — | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/webrun-modules` | `org.statewalker.preview` (tests); its test application (`tests/app.ts`) |
| `org.statewalker.build-notebooks` | A builder of notebooks: each Markdown or Observable Notebook Kit notebook compiled by `@statewalker/notebook-build`'s stages into a page that runs its cells in the browser (npm imports and the runtime from a CDN), other files copied; a cell that does not compile as a problem at its line; the nature of a project with a `notebooks` folder. | — | `org.statewalker.build` (`Builder`, `./builder`), `system.files` (`Nature`); `@statewalker/notebook-build`, `linkedom` | its test application (`tests/app.ts`) |
| `org.statewalker.preview` | A project's build output on a session origin of its own (PeerShare's session shell, `org.statewalker.peershare/session`), framed in a member's preview view, read as the member through the content route, reloaded when a build writes it; COEP and CORP on what it serves when the page is cross-origin isolated. | — | `org.statewalker.build/api` (`outputFolder`, `Build`), `org.statewalker.peershare` (`./session`), `system.files`, `system.l10n`; `Views`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | its test application (`tests/app.ts`) |
| `org.statewalker.matrix` | Matrix chat in the workbench: a Matrix view framing cellb.dev `apps/matrix`'s browser client on its own origin, pointed at a homeserver on CellB the fragment does not run (`pnpm matrix node` or `pnpm matrix browser`); two settings, `client` and `homeserver`; when no homeserver answers, the view says so and names the command that starts it. No server part. | `ShowMatrix`, `frameUrl` (`./api`) | `system.l10n`; `Views`; client half: `core.workbench.view-shadcn`, `core.ui.view-shadcn` | its test application (`tests/e2e/`) |

## 4. Applications (`apps/`)

### apps/notes

**Meaning.** The notes application (the old `apps/notes` on the platform, statewalker-root#831):
the files, the explorer, Markdown and PDF, and quick notes, as a configuration of fragments with
its hosts, its page and its tests. Its part of the cross-host scenario is the platform's model on
notes runtimes: runtimes from one application (an overlay adding a fragment), views from other
fragments, isolation, settings by scope, fragments installed and removed while it runs, the
vault, laziness, sleep and wake, the UI as view objects, attach, the files commands, the host's
storages, the workbench, MCP, identity and access, export and import, and the notes export as a
job (statewalker-root#881). It was apps/platform-model,
the platform's code base begun as a prototype (statewalker-root ADR
2026-12-14-prototype-is-the-platform), until every application got a folder of its own
(statewalker-platform#338); its design notes are [platform-architecture.md](platform-architecture.md)
and [platform-notes.md](platform-notes.md).

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx` (its first files), `scripts/build.ts`,
`scripts/run.ts` (`<host>`: `scripts/scenario.ts` on every host, then attach in two tabs in the
browser; `serve`), `tests/`.
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.page.browser`,
`core.workbench.view-shadcn`, `devkit.app-shell.node`, `system.files`, `system.explorer`,
`system.l10n`, `system.workbench`, `system.jobs` (with their sidecars), `org.statewalker.markdown`,
`.pdf`, `.notes`; `.image` and `.notes-export` offered to add.
**Used by.** Nobody: an application.

### apps/assistant

**Meaning.** The assistant application (statewalker-root#847): the workbench, a todo list, a tally,
agent sessions under the user's policy on `system.agents` and the planner's agent plugin, as a
configuration of fragments (`application.ts`, `catalog.ts`) with its hosts, its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`serve`), `tests/`.
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.l10n`, `system.workbench` (with their sidecars),
`system.agents`, `org.statewalker.assistant`, `.planner`, `.tally`, `.todos`.
**Used by.** Nobody: an application.

### apps/chat

**Meaning.** The chat application (sandclaw's chat-mini and wiki-viewer, #313): the files, the
explorer and the viewers, plus `org.statewalker.chat` (agent sessions run through the assistant
on `system.agents`) and `org.statewalker.wiki` on `org.statewalker.search`, as a configuration of fragments with its hosts,
its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`serve`), `tests/` (`agents.test.ts`: chat sessions on the harness, whose agent searches a wiki).
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`
(with their sidecars), `system.agents`, `org.statewalker.markdown`, `.image`, `.pdf`,
`.assistant`, `.chat`, `.wiki`.
**Used by.** Nobody: an application.

### apps/files

**Meaning.** The files application (the old `apps/files` on the platform, statewalker-root#827):
the explorer over every storage (S3 among them), the editors and the workbench, as a configuration
of fragments with its hosts (S3 enabled beside each host's own backends), its page (which carries
the old app's data over) and its tests: most of the platform's end-to-end tests run on it.

**Entry points.** `src/hosts/entry-*.ts` and `backends.ts`, `web/main.tsx`, `scripts/build.ts`,
`scripts/run.ts` (`<host>`: `scripts/scenario.ts`, the S3 step; in the browser `scripts/page.ts`
and `scripts/phone.ts`, the page by clicks; `serve`), `tests/` (22 files).
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts,
`core.page.browser`, `core.workbench.view-shadcn`, `devkit.app-shell.node`, `system.files`,
`system.explorer`, `system.s3`, `system.peers`, `system.l10n`, `system.workbench` (with their
sidecars), `org.statewalker.markdown`, `.portable-text`, `.image`, `.javascript`, `.pdf`.
**Used by.** Nobody: an application.

### apps/file-sync

**Meaning.** The file-sync application (statewalker/statewalker-root#861): peers share folders and
keep them in sync, as a configuration of fragments: the files, the explorer, `system.peers`,
`org.statewalker.git`, `org.statewalker.peershare` and `org.statewalker.file-sync`, with its hosts,
its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/machines.ts`
(machines on one HTTPeers mesh, each a Node host), `scripts/run.ts` (`browser`: its layout;
`node`: `scripts/file-sync.ts`, two peers' pages in Chromium on their Node hosts; `serve`;
`screenshots`), `tests/`.
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`,
`system.peers`, `org.statewalker.git`, `org.statewalker.peershare` (with their sidecars),
`org.statewalker.file-sync`; `httpeers-access`, `httpeers-bridge` (the machines' mesh).
**Used by.** Nobody: an application.

### apps/peershare

**Meaning.** The PeerShare application (sandclaw's PeerShare, #326): the files, the explorer and
`org.statewalker.peershare`, as a configuration of fragments with its hosts, its page (and the
fragment's session origins) and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`: `scripts/peershare.ts`, its scenario in Chromium: two members, a relay, a local proxy,
a Service in a session origin of its own; `serve`), `tests/`.
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.files`, `system.explorer`, `system.l10n`, `system.workbench`
(with their sidecars), `org.statewalker.peershare`; `httpeers-share`, `libp2p` (the scenario's
relay and bridge).
**Used by.** Nobody: an application.

### apps/processes

**Meaning.** The processes application (statewalker-fsm's process explorer and debugger as one,
statewalker-root#792) and the examples application (the fragment's `examples` library set): the
workbench, `org.statewalker.fsm-process` and (in the processes application) `system.jobs`, whose
Jobs views list each member's runs, as a configuration of fragments with its hosts, its page and
its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`<host>`: `scripts/processes.ts`, the explorer's and debugger's tests through each host's edge
and view hub, and the page by clicks in the browser; `serve`), `tests/` (`processes-app.test.ts`,
`process-examples.test.ts`, `docsite.test.ts`, `fsm-process.test.ts`).
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.l10n`, `system.workbench` (with their sidecars),
`org.statewalker.fsm-process`; `fsm.process` (vendored, its tests).
**Used by.** Nobody: an application.

### apps/sandbox

**Meaning.** The sandbox application (statewalker-root#848): the files, the notes and
`org.statewalker.sandbox` (a script in a random-origin iframe behind the page's broker), as a
configuration of fragments with its hosts, its page and its tests.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `scripts/build.ts`, `scripts/run.ts`
(`browser`: `scripts/sandbox.ts`, its scenario in Chromium; `serve`), `tests/`.
**Uses.** `core.kernel`, `core.app-runtime/access`, the three hosts,
`core.workbench.view-shadcn`, `devkit.app-shell.node`, `system.files`, `system.l10n`,
`system.workbench` (with their sidecars), `org.statewalker.notes`, `.sandbox`.
**Used by.** Nobody: an application.

### apps/template

**Meaning.** The smallest application, to copy: `application.ts` (its id, brand and fragments:
`system.l10n`, `system.workbench`, `org.statewalker.hello`), `catalog.ts`, the hosts' entries, its
page, a build, its hosts' runner and scenario, and tests on the in-process host.

**Entry points.** `src/hosts/entry-*.ts`, `web/main.tsx`, `web/cellb-host.ts` (one call to
`serveBrowserHost`), `scripts/build.ts`, `scripts/run.ts` (`<host>`: `scripts/scenario.ts` on
every host; `serve`), `tests/hello.test.ts`.
**Uses.** `core.kernel`, `core.app-runtime`, the three hosts, `core.workbench.view-shadcn`,
`devkit.app-shell.node`, `system.l10n`, `system.workbench` (with their sidecars),
`org.statewalker.hello`.
**Used by.** Nobody: copied to start an application.

## 5. Translation sidecars

A sidecar is a fragment of its own (`<host id>.l10n`, `defineSidecar({ of, locales, assets })`),
installed and removed beside its host at run time (ADR fragment-and-key-naming, point 10): one
sidecar per fragment with every language, a `<locale>.json` each, and a language's files in
`assets/<locale>/` (the human's decision on statewalker/statewalker-root#851). It ships inside its
host's package as the `./l10n` entry, `src/l10n/` (ADR packaging-and-first-publish, decision 7;
statewalker/statewalker-root#951): an application lists it from that entry
(`import texts from "@statewalker/fragment.git/l10n"`), and nothing else of the host imports it.
A sidecar for one more language (`<host id>.l10n-<locale>`) stays a package of its own.

| Host fragment | Sidecar | Entry | Languages | Used by |
|---|---|---|---|---|
| `system.l10n` | `system.l10n.l10n` | `@statewalker/system.l10n/l10n` | de, fr, ru | every application |
| `system.workbench` | `system.workbench.l10n` | `@statewalker/system.workbench/l10n` | de, fr, ru (and each language's badge) | every application |
| `system.jobs` | `system.jobs.l10n` | `@statewalker/system.jobs/l10n` | de, fr, ru | `apps/template`, `apps/notes`, `apps/processes` |
| `system.files` | `system.files.l10n` | `@statewalker/system.files/l10n` | de, fr, ru | `apps/files`, `apps/notes`, `apps/chat`, `apps/peershare`, `apps/sandbox` |
| `system.explorer` | `system.explorer.l10n` | `@statewalker/system.explorer/l10n` | de, fr, ru | `apps/files`, `apps/notes`, `apps/chat`, `apps/peershare` |
| `system.s3` | `system.s3.l10n` | `@statewalker/system.s3/l10n` | de, fr, ru | `apps/files` |
| `org.statewalker.markdown` | `org.statewalker.markdown.l10n` | `@statewalker/fragment.markdown/l10n` | de, fr, ru | `apps/files`, `apps/notes`, `apps/chat` |
| `org.statewalker.image` | `org.statewalker.image.l10n` | `@statewalker/fragment.image/l10n` | de, fr, ru | `apps/files`, `apps/chat`, `apps/notes` (offered) |
| `org.statewalker.notes` | `org.statewalker.notes.l10n` | `@statewalker/fragment.notes/l10n` | fr | `apps/notes` |
| `org.statewalker.notes-export` | `org.statewalker.notes-export.l10n` | `@statewalker/fragment.notes-export/l10n` | de, fr, ru | `apps/notes` (offered) |
| `org.statewalker.chat` | `org.statewalker.chat.l10n` | `@statewalker/fragment.chat/l10n` | de, fr, ru | `apps/chat` |
| `org.statewalker.git` | `org.statewalker.git.l10n` | `@statewalker/fragment.git/l10n` | de, fr, ru | `apps/file-sync` |
| `org.statewalker.doc-versions` | `org.statewalker.doc-versions.l10n` | `@statewalker/fragment.doc-versions/l10n` | de, fr, ru | — (no application lists it yet) |
| `org.statewalker.search` | `org.statewalker.search.l10n` | `@statewalker/fragment.search/l10n` | de, fr, ru | `apps/chat` |
| `org.statewalker.typescript` | `org.statewalker.typescript.l10n` | `@statewalker/fragment.typescript/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build` | `org.statewalker.build.l10n` | `@statewalker/fragment.build/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-astro` | `org.statewalker.build-astro.l10n` | `@statewalker/fragment.build-astro/l10n` | de, fr, ru | — |
| `org.statewalker.build-bundle` | `org.statewalker.build-bundle.l10n` | `@statewalker/fragment.build-bundle/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-modules` | `org.statewalker.build-modules.l10n` | `@statewalker/fragment.build-modules/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.build-notebooks` | `org.statewalker.build-notebooks.l10n` | `@statewalker/fragment.build-notebooks/l10n` | de, fr, ru | — |
| `org.statewalker.preview` | `org.statewalker.preview.l10n` | `@statewalker/fragment.preview/l10n` | de, fr, ru | `apps/code-studio` |
| `org.statewalker.matrix` | `org.statewalker.matrix.l10n` | `@statewalker/fragment.matrix/l10n` | de, fr, ru | — |
| `org.statewalker.wiki` | `org.statewalker.wiki.l10n` | `@statewalker/fragment.wiki/l10n` | de, fr, ru | `apps/chat` |
| `org.statewalker.peershare` | `org.statewalker.peershare.l10n` | `@statewalker/fragment.peershare/l10n` | de, fr, ru | `apps/peershare` |
| `org.statewalker.fsm-process` | `org.statewalker.fsm-process.l10n` | `@statewalker/fragment.fsm-process/l10n` | de, fr, ru | `apps/processes` |

## 6. The repository's own checks

`tests/` at the root holds what spans modules: `architecture.test.ts` (the layouts, names,
README template, the core list and its boundary, keys), `retired.test.ts` (deleted packages stay
gone), `no-react-in-packages.test.ts`, `release-coverage.test.ts`. `scripts/repo-map.mjs` writes
the README's module map, which the architecture test checks.

## 7. What the module design changed

statewalker/statewalker-root#851 asked, for every module above, whether it can be removed or
merged, how it can be simplified, and what happens if it is deleted. The answers are in
statewalker-root's `subjects/platform/research/platform-module-design.md`. What it changed here:

- The CellB browser host left the applications: `core.host.browser/worker`'s
  `serveBrowserHost({ name })` in place of a 111-line copy per application.
- The A2UI package (core.a2ui) merged into `core.kernel` as `./a2ui` and `./client`, so the core has ten packages
  (ADR minimal-core, amended).
- `core.app-runtime/edge`'s interface is `edge` alone.
- The translation sidecars are one package per fragment (`<id>.l10n`): 22 packages became 8. Since
  statewalker/statewalker-root#951 each is its host package's `./l10n` entry.

Proposed next, filed in this repository's issues: picked folders and OPFS prefixes named per
application (#307), one socket admission in `core.app-runtime` (#308), the page as an object rather
than module state, with client halves only through their `ClientContext` (#309), and the edge's
routes in one table (#310).
