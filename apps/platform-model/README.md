# platform-model: the platform's code base

This app began as the prototype on branch `prototype/platform-model`. It is now the platform's
code base: it grows into the product here, and is split into `packages/` and `fragments/` one
module at a time (statewalker-root ADR `subjects/platform/adr/2026-12-14-prototype-is-the-platform.md`
and its amendment). It is a package of the pnpm workspace (`@statewalker/platform-model.app`): its
dependencies come from the root catalog (`catalog:`, or the named catalog `platform` where it runs
other versions than the rest of the repository), and it keeps its own Biome configuration. The findings and what they consolidate are in
[NOTES.md](NOTES.md), the verdicts on the spike ticket statewalker/statewalker-root#747. The model
it tests is statewalker-root's `subjects/platform/research/platform-model-spike.md`: profiles, applications, fragments, app runtimes as Durable Objects, and
Workspace / Project / Resource extended by the adapters fragments contribute.

**The question:** can the five adapter mechanisms, the two porcelain designs, the fragment manifest
formats and the runtime/profile pieces spread over statewalker-platform, statewalker-shared and
the root research collapse into one small model that runs unchanged on workerd and CellB? And,
on that model: can storages (FilesApi backends) be registered per host, and can the UI (an
explorer and editors) be sent by the runtime as A2UI, opening resources by URI rather than files?
And, in TypeScript: can adapters and commands be typed end to end (tokens with types), and how
does one fragment export its contract to another? The answers are in
[ARCHITECTURE.md](ARCHITECTURE.md).

**This round** (NOTES.md §14): statewalker-platform's `apps/files` ported to the model, as the
**Files** application (`apps/files.ts`):
- the same files commands, run by menus, keys, buttons, the JSON API and agents alike;
- menus, context menus, dialogs, notifications and a settings dialog (settings registered in
  groups, User and Workspace scopes, after Theia), from a workbench fragment;
- S3 buckets mounted beside the other storages;
- languages (English, German, French, Russian), and the user's preferences (language, theme)
  stored as settings in their profile (NOTES.md §15).
- at par with apps/files (NOTES.md §16): icons; an explorer that draws only the rows on the
  screen, and several explorers each on its own folder; a name and a mount point for every
  storage, edited in Settings › Mounts; Markdown in CodeMirror with a preview or in a rich-text
  editor (Portable Text), the default picked in the settings; the browser's own storages (OPFS, a
  picked folder) mountable on every host.
- the user's mounts stored in their profile, so every runtime of theirs has them, and storage
  keys in their vault, sealed and unsealed by a page holding the password (NOTES.md §17).

The rounds before (NOTES.md §11–§13) built:
- the UI as view objects, on `@statewalker/webrun-views` (its declarative view types run the
  fragments' `ViewType`s) and `@statewalker/webrun-views-react` (statewalker/statewalker-root#806;
  copies of statewalker-shared's `shared-views*` before): the runtime publishes them, and every
  subscriber connection (a tab, an agent) gets them as A2UI surfaces;
- a page in React, shadcn/ui and Tailwind, with DockView panels themed by the same tokens.

## One scenario, eighteen checks, five hosts

One scenario ([scripts/scenario.ts](scripts/scenario.ts)) runs on five hosts (in process, workerd, CellB on
Node, CellB in a browser tab, and the Cloudflare deployment under `wrangler dev`) and checks each step:

1. Three app runtimes from one **application template**: `alice/notes`, `bob/notes`, and
   `alice/research` with an overlay that adds the image fragment.
2. A resource written through the files fragment, read as `resource+html://…` and as an outline
   through the markdown fragment's adapters; memoized views recompute after a write. Content
   lives in a real `FilesApi`: `SqliteFilesApi` in the files instance's Durable Object SQLite,
   reached from the runtime through `webrun-files-rpc`.
3. Isolation: Bob's runtime of the same application has its own data.
4. **Settings by scope**: fragment default < application < user profile < workspace (app
   runtime) < project, each answer telling where it came from.
5. What a resource offers depends on its MIME type and on the runtime's fragments
   (`resource+thumb://…?w=256`, `resource+meta://…`).
6. A fragment installed and removed while the runtime runs; its data stays.
7. The **vault**: the profile Durable Object stores only ciphertext; the client unlocks.
8. Laziness: which fragment instances were called since the wake.
9. Sleep (process restart), wake: the configuration, settings and data are back, and an html view
   wakes only the files instance.
10. **UI as view objects**: two connections to one runtime (a "tab" and an "agent"):
    - `ShowExplorer` publishes the explorer: both get its surface;
    - the tab clicks `readme.md`: both get the markdown editor;
    - the tab types (a `setData` write): the agent sees the draft; the agent saves: the tab sees
      the outline;
    - a write through the JSON API reloads the open editor;
    - `todo.txt` opens in the plain editor, a PNG in the image viewer, a PDF in the PDF viewer.
11. **The files commands**, by URI:
    - new folder; new file (opened and revealed);
    - rename (its editor follows); move;
    - `copy-to` into the same folder (a free name, `roadmap copy.md`); duplicate;
    - `move-to` of a folder into itself, refused; delete (its editor closes);
    - write, read, stat, list; File Properties; editors-for; Open With.
12. **Projects on the host's storages**: each FilesApi backend the host registered besides
    `sqlite` (`node`, or `opfs` and `local`) gets a project mounted, a note created and saved.
    The file is then read back the way the host sees it (`node:fs`, OPFS).
13. Sleep again: a reconnecting client gets its surfaces back resumed, an unsaved draft included,
    and the mounted projects and their notes.
14. **The workbench**: the menu bar the fragments' menu items make (File, Edit, View, with keys).
    - **Dialogs.** The tab runs New File… from a menu, the dialog shows on every connection, and
      the agent answers it. Delete asks (Cancel keeps the file); a clash asks Replace / Keep Both /
      Skip; a drop asks Copy or Move.
    - **Notifications.** The clipboard pastes into a folder; a failing command run from a menu
      becomes an error notification.
    - **Settings.** The settings dialog lists the settings the fragments registered, by group
      (Files › Explorer, Editor › Markdown). A value set there applies at once, in the User scope
      (the profile) or the Workspace one (which wins); a reset goes back to the next scope's.
      Closing the dialog closes it for every connection.
    - **Languages.** Display Language… asks in a dialog and the agent picks French. The choice is
      alice's setting, stored in her profile, so her other runtime speaks French and bob's does
      not. The menus, the page's texts, a Delete dialog, sizes and the panel's status follow.
      Then Russian, by argument, with its plural forms ("2 элемента"). The theme toggles the same
      way; both reset to English and light.
    - **File panels.** A panel navigates, sorts and selects several, and Copy with no URI takes
      the panel's selection.
15. **S3** (when an endpoint answers, see "How to run it"), in an `alice/files` runtime of the
    Files application:
    - an S3 storage added by command and mounted as the project `s3-team-bucket`; no answer
      carries its secret key;
    - write, read, new folder, `copy-to` from another project (a file and a folder), `move-to`
      out, rename, duplicate, delete, each checked in the bucket itself;
    - a bucket file opens in the Markdown editor;
    - a wrong key is reported; changing the bucket without the key is refused;
    - test, then remove (the bucket is kept).
16. **MCP** (hosts with an edge): an agent's token, narrowed to read tools, lists and calls them.
17. **Identity and access** (hosts with an edge; statewalker/statewalker-root#740): attaching
    without a valid token is refused; a token narrowed to agent reads cannot write, attach or
    share; a viewer does not see a path the owner's rules hide from viewers, and reading it
    answers 404. The rest is tested in process (`test/access.test.ts`): roles and teams, path rules
    for the runtime and per project, the files commands walking a caller's guarded storage, an
    instance's `access/check`, the safety net over replies and view frames, consent per runtime.
18. **The processes application** (statewalker/statewalker-root#792, [scripts/processes.ts](scripts/processes.ts)):
    statewalker-fsm's explorer tests on the fragment's engine (statewalker-fsm's, #785), in
    `alice/processes`: the library, a Start form refusing an empty required parameter, a run
    started; its request approved; another declined with a reason; one terminated, one cancelled;
    the runs kept across a new connection; a run left running by a restart, then answered; a run
    that sleeps through a restart, woken by its instance's alarm; Expense's questions, a file
    refused then one uploaded, its summary read, approved; Pair's sub-processes; the debugger's
    panels (#786): Steps started paused from its definition, stepped, stopped at a breakpoint with
    a watch and a console query, then run to its end; with an edge, a writer may not terminate and
    a reader may not start; then the examples application's Triage, its agent's question
    answered. Below, "The processes application", says what is ported and what is not.

In the browser run, the Files application's page is then driven by clicks, with an agent
connected to the same runtime (steps 16–22):
- open a note (the agent sees its editor), type, save; the agent types and the page shows it;
- File > New File… answered in its dialog; the context menu's Rename…;
- the Delete key's dialog, which the agent sees too; Ctrl+C's notification;
- open a PDF: the page loads the PDF fragment's client half, and EmbedPDF draws the pages;
- View > Display Language… picks French: menus, dialogs, the settings and the page follow; a
  reload keeps it, and dark mode the same way (both stored in the user's profile);
- the app in several states: tree and editor, a context menu, a dialog, image and File
  Properties, a file panel, settings, French, the Add S3 Storage dialog, a mounted bucket, two at
  phone width, dark mode.
- a folder of 2000 files, scrolled to its end; a second explorer on `docs/`; a note in the
  rich-text editor after the setting picks it; Browser Storage mounted and written to by the
  runtime, then listed in Settings › Mounts.
- the toolbar's icons load; clicking an open file shows its tab; Open With lists the editors by
  name; upload from the toolbar and a folder's context menu, and Download.
- typing in an editor writes the file with no Save; at phone width, the context menu's Properties
  replaces the explorer on screen with welcome.md's properties.
- the explorer by keys (Up, Shift+Down), F2 renaming in place, a row's "…" menu, the list mode
  and a sibling folder from the breadcrumb; File Properties following the tab in front.

Then the sandbox application's iframe, and the PeerShare application ([scripts/peershare.ts](scripts/peershare.ts),
#326): Dirk and Claudia, two browser contexts with a runtime each, a relay, Dirk's local proxy and an
app with a WebSocket. Dirk shares the app from his Sharer view and invites Claudia; her Guest view
joins, and the app shows in a session origin of its own (`ps-<name>.localhost`, the session shell
served by `servePage`'s `hosts`), its WebSocket over the mesh; Dirk revokes her and she is told.

Then (step 28) the processes application's page (`?app=org.statewalker.app.processes`) by
clicks: the library in the left column, an empty title refused in the Start form, a run started,
its request approved in the run's view and the runs list following, another declined with a
reason, Terminate behind its AlertDialog, and the runs kept across a reload; then Expense by
clicks (its questions, a receipt uploaded, the summary previewed, approved) and the debugger from
View › Debugger (Steps started paused, Step into, the Data panel following).

Screenshots go to `data/browser.png`, `data/browser-phone.png`, `data/browser-pdf.png`,
`data/files-*.png`, `data/peershare-*.png`, `data/processes.png` and `data/processes-debugger.png`.

## The processes application

`processesApp` (`apps/processes.ts`, `org.statewalker.app.processes`) is statewalker-fsm's
`apps/fsm-process-explorer` and `apps/fsm-process-debugger` as one application on the platform
(statewalker/statewalker-root#792; one application, decided on #645 Q2): the workbench and the
fragment [org.statewalker.fsm-process](../../fragments/org.statewalker.fsm-process).
The fragment runs statewalker-fsm's engine (#785), and the debugger's panels are workbench views
(#786). `processExamplesApp` (`org.statewalker.app.process-examples`) is the same application on
the fragment's `examples` library set: fsm.process's example processes, their agents played by
their scripted stand-ins, and DocSite's registered run, imported with `import-run`.

Ported, on the fragment's engine and statewalker-fsm's apps' processes (and the fragment's own
`review` and `greet`), each test named after the one it ports: in process in
[test/processes-app.test.ts](test/processes-app.test.ts), on every host as step 18, and in the
browser's page by clicks as step 28.

| statewalker-fsm test | Here |
|---|---|
| explorer: lists the library and starts a process from a form generated from its parameter schema | ported (a required parameter refused) |
| explorer: answers requests of every kind: questions, files, approval, with a file preview | ported (Expense: its questions, a file refused then one uploaded, the summary previewed, approved; its files downloaded as a zip and a tar.gz archive) |
| explorer: downloads an ended run's files once its views are gone (a restart) | ported (the zip archive, after every object slept) |
| explorer: declines a request with a reason | ported (review and Expense) |
| explorer: shows a run's sub-processes, each with its own request to answer | ported (Pair) |
| explorer: shows a run in the graph view, its active state highlighted | ported as the run's model: its chart and the token's path (the page lists the active states; no graph is drawn) |
| explorer: terminates a run | ported (an owner's act; Terminate behind an AlertDialog) |
| explorer: keeps its runs across a reload | ported |
| explorer: resumes the runs left running by a restart, so their requests can be answered | ported (every object put to sleep) |
| explorer: keeps no git reflog in its run repositories; skips a run another tab advances (Web Locks) | out of scope: the browser page's own engine on OPFS (statewalker-fsm's libraries); here the engine is the fragment instance's, one per app runtime, its lock the instance |
| debugger: opens a definition without a run, its chart and no history; Start paused opens the run paused | ported |
| debugger: drives Run control at the live edge, and moves the cursor behind it | ported |
| debugger: goes live again from behind the edge, and runs the run to its end | ported |
| debugger: stops at a breakpoint, shows watches, and evaluates the console | ported |
| debugger: answers a run's request from the debugger, and the run goes on | ported (the request answered on the run's view) |
| debugger: downloads an instance's files as they were at a history entry | ported (the zip archive at each history entry) |
| debugger: reopens a run left waiting after its engine restarted, and the run goes on | ported |
| debugger: restarts from the cursor: the alternative run opens, live | ported |
| debugger: cancels a live run; terminates a live run | ported |
| debugger: opens finished runs read-only, after a reload too; moves the cursor of a finished run with the commands, after a reload too | ported |
| debugger: shows a run's sub-processes in the run tree, and the picked one's data | ported (Trio) |
| debugger: groups a run's many sub-processes in the run tree and the timeline | ported (Crowd) |
| debugger: places each panel in a tab of its own, all following the picked state | ported (each panel a workbench view) |
| debugger: builds every control from the shared components (three tests) | out of scope: they test statewalker-fsm's own renderer; the fragment's panels are its own, on the shadcn kit (`tests/client.test.tsx`) |
| explorer and debugger: `examples.test.ts` (each example runs to its end, answered in the Requests panel) | ported in [test/process-examples.test.ts](test/process-examples.test.ts), on the examples application (the fragment's `examples` set; agents played by their scripted stand-ins); Triage on every host too |
| debugger: `docsite.test.ts` (DocSite's registered run: a breakpoint on a section's Draft, failed sections parked and retried, the publish approval, back on the timeline and restart) | ported in [test/docsite.test.ts](test/docsite.test.ts) (the registered run imported with `import-run`), in process; its "zooms the timeline, and no two labels on a row overlap" tests statewalker-fsm's own timeline renderer, not ported |


## How to run it

```sh
pnpm install                 # at the repository's root; Node 24 or later: it runs the .ts scripts as they are
pnpm --filter "@statewalker/platform-model.app^..." run build   # the workspace packages it imports, once and after changing them
pnpm test                    # Vitest: adapter rules, runtime checks, import rule, the scenario in process
pnpm run typecheck           # tsc (TypeScript 7), including test/token-types.ts, which must fail where marked
pnpm run lint:check          # Biome (`pnpm run lint` rewrites)
node scripts/run.ts node     # the scenario, in process (`@statewalker/core.host.node`), a project in data/node-folder
node scripts/run.ts workerd  # on workerd (src/hosts/entry-workerd.ts bundled by Rolldown), restart = process restart
node scripts/run.ts cloudflare  # the Cloudflare deployment under `wrangler dev --local`, restart = process restart
node scripts/run.ts cellb    # on CellB (loadProject over wrangler.jsonc), restart = close and reload
node scripts/run.ts bun      # CellB on Bun (devkit's cellb-server in a Bun process), restart = process restart
node scripts/run.ts browser  # CellB in a headless Chromium tab, restart = reload; then the page by clicks
node scripts/run.ts peershare  # PeerShare alone in Chromium: Dirk shares, Claudia joins (CHROME=/path picks the browser)

node scripts/run.ts serve browser 8080   # the page for a person: http://127.0.0.1:8080/?host=browser
                                         # (all of it in the tab; ?runtime=… picks another runtime)
node scripts/run.ts serve node 8080      # the same page on the Node host: http://127.0.0.1:8080/
                                         # (kept in data/serve-node: a restart keeps users and mounts)
                                         # ?runtime=alice/processes&app=org.statewalker.app.processes:
                                         # the processes application (the FSM process explorer)

node scripts/build.ts cloudflare   # only the Cloudflare deployment, in cloudflare/ (below)

docker run -d --name rustfs -p 9000:9000 rustfs/rustfs   # an S3 endpoint for step 15 and the page
```

**The Cloudflare deployment** (statewalker/statewalker-root#742) is generated from the catalog,
never written by hand ([core.host.workerd cloudflare.ts](../../packages/core.host.workerd/src/cloudflare.ts)):
- the app runtime's Worker, `platform-model` ([core.host.workerd worker.ts](../../packages/core.host.workerd/src/worker.ts)): the edge,
  `AppRuntimeDO` and `ProfileDO`, and a service binding (`FRAGMENT__<ID>`, entrypoint
  `FragmentEntrypoint`) to each fragment Worker;
- one Worker per fragment with a server half, `platform-model-<id, dots to hyphens>`
  ([core.host.workerd fragment-worker.ts](../../packages/core.host.workerd/src/fragment-worker.ts)): its `FragmentDO` instances, one per
  (app runtime, fragment), with no public URL (`workers_dev: false`). Its entrypoint reaches only
  instances of its own fragment.

`node scripts/build.ts cloudflare` writes each Worker's `index.js` and `wrangler.json` to
`cloudflare/<name>/`. `node scripts/run.ts cloudflare` runs all of them in one `wrangler dev`
process in local mode (no account, nothing deployed). A real deployment would run `wrangler deploy -c
cloudflare/<name>/wrangler.json` for each fragment Worker, then for the app runtime's Worker, with the
gateway's keys set as its secrets (`wrangler secret put AUTH_PUBLIC_KEY`, `AUTH_SECRET_KEY`).

Step 15 and the page's S3 screenshots need an S3 endpoint:
- `S3_TEST_ENDPOINT`, by default `http://127.0.0.1:9000` (the RustFS above);
- its keys, `S3_TEST_ACCESS_KEY` and `S3_TEST_SECRET_KEY` (RustFS's `rustfsadmin` by default).

The runs create the bucket `platform-model` and allow any origin to call it (CORS: the tab's
Worker calls S3 itself). Each run writes under its own prefix. Without an endpoint, step 15 is
skipped and says so.

TypeScript throughout, run without a compile step: Node and Vitest strip the types, and
`tsc --noEmit` only checks them. Bundles are built by Rolldown (`scripts/build.ts`, run by the
scripts before they need them):
- workerd's Worker, since workerd resolves no npm packages;
- the page, its CellB worker host and the fragments' client halves, into `web/build`.

Rolldown bundles the Workers too:
- workerd's Worker, `workerd/worker.js`;
- CellB on Node's, `workerd/worker-node.js` (`wrangler.jsonc`'s `main`, from
  `src/hosts/entry-node.ts`).

Both resolve packages as a browser does, so the AWS SDK comes in as its fetch-based build. CellB
would bundle a TypeScript `main` itself with esbuild, but takes the SDK's Node build, which fails
at run time (`emitWarningIfUnsupportedVersion2 is not a function`).

cellb's `bundleWorkerForBrowser` builds the browser's Worker, with esbuild, CellB's optional peer,
which is why esbuild stays in `devDependencies`.

## Where things live

| Path | What it is |
|---|---|
| `ARCHITECTURE.md` | typed tokens, how fragments register adapters and commands, and how they import each other |
| `../../packages/core.kernel/src/` (`@statewalker/core.kernel`) | the model, host-free: `tokens.ts`, `registry.ts`, `adaptable.ts`, `workspace.ts` (handles, URIs, views, memo), `fragment.ts` (the format, `contribute`, `checkRequires`), `runtime-api.ts` (`Settings`, `Vault`), `catalog.ts` |
| `../../packages/core.app-runtime/src/` (`@statewalker/core.app-runtime`) | the three Durable Object bodies: `runtime-cell.ts` (configuration, settings and vault adapters, the client surface), `fragment-cell.ts` (a fragment's instance), `profile-cell.ts` |
| `../../packages/core.app-runtime/src/` (storage) | `kv.ts` (the JSON kv over DO SQLite), `files-backends.ts` (the backend registry and `sqlite`), `page-files.ts` / `page.ts` (the page's storages served to the runtime, its `./page` entry) |
| `../../fragments/system.s3/src/backend.ts` (`@statewalker/system.s3/backend`) | the `s3` backend, enabled by `src/hosts/backends.ts` on every host, and a DOMParser for the SDK where there is none |
| (package) | `@statewalker/core.access` (`packages/core.access`): session tokens (Biscuit), attenuation, the authorizer the app runtime runs (NOTES §21, §28) |
| `../../packages/core.edge/src/` (`@statewalker/core.edge`) | `edge.ts` (the one edge every host answers through: sign-in, the token check, the runtime's public methods, the content route, the WebSocket upgrades, the debug routes with `DEBUG_API`), `mcp.ts` (the runtime's `mcp`-exposed commands as an MCP server at `/mcp/<user>/<name>`, NOTES §22) |
| `../../packages/core.edge-peers/src/` (`@statewalker/core.edge-peers`) | `peers.ts` (the edge served to HTTPeers peers, `/peers/<peerId>/…` on the calling side, NOTES §23) |
| `../../packages/core.host.node/src/` (`@statewalker/core.host.node`) | `local-host.ts` (the cells in one process), `backends.ts` (the `node` files backend) |
| `../../packages/core.host.workerd/src/` (`@statewalker/core.host.workerd`) | `worker.ts` (`runtimeWorker(catalog)`: DO shells over the edge), `fragment-worker.ts` (one fragment's Worker on Cloudflare), `cloudflare.ts` (the deployment's configurations from the catalog) |
| `../../packages/core.host.browser/src/` (`@statewalker/core.host.browser`) | `worker.ts` (`serveBrowserHost`: CellB in the page's Dedicated Worker, which `web/cellb-host.ts` calls), `backends.ts` (the `opfs` and `local` files backends), `folder-handles.ts` |
| `src/hosts/` | the app's entries, its catalog on each host: `entry-workerd.ts`, `entry-node.ts`, `entry-browser.ts` |
| `../../packages/core.kernel/src/` (`@statewalker/core.kernel/a2ui`, `/client`) | `a2ui-messages.ts` (the platform's A2UI 1.0 builders, over webrun-views' `ui`), `a2ui-views.ts` (the `Editor` view, editor refs and head), `client-half.ts` (what a client half gets: the instance context, `draftText`) |
| `../../fragments/system.files/src/code-editor.ts` (`@statewalker/system.files/code-editor`) | CodeMirror for the editing fragments' client halves |
| `../../packages/core.app-runtime/src/` (views) | `runtime-views.ts` (the fragments' view types on `@statewalker/webrun-views/declarative`'s hub, with what the runtime adds: callers' tokens, read-only users, connections, component ids, `socketPort`), `subscriber.ts` (a client stub for the scenario and tests) |
| `../../packages/core.page.browser/src/` (`@statewalker/core.page.browser`) | the page's runtime without React: transports (`platform.ts`), page storages, page actions, and the vault's client half (WebCrypto, `vaultAgent`, `pageVault`) |
| `../../fragments/<id>/src/` (`@statewalker/<id>`, `@statewalker/fragment.<name>`) | every fragment of the catalog, a package of the repository since statewalker-root#759 (S10), with its sidecars; `scripts/build.ts` `fragmentFolder(id)` finds its folder |
| `apps/` | `files.ts` (the Files application: the page's default), `notes.ts`, `catalog.ts` (what the host runs) |
| `../../fragments/system.files/` | the storage behind resources, and every operation on files: opening in the editors each fragment declares (`editors.ts`), create, rename, move, copy, delete, upload, download, mounts (`operations.ts`, `ops.ts`); the text editor |
| `../../fragments/system.workbench/`, `explorer/`, `s3/`, `l10n/` | the menus, dialogs, notifications and settings dialog; the Explorer (a tree or a list, by keys), File Properties, file panels, which run the files commands on their selection (`FileSelection`); S3 storages; the display language and the texts in it |
| `../../fragments/<id>.l10n/` | a fragment's translation sidecar, every language in one package (`system.explorer.l10n`): `src/<locale>.json` each, `src/index.ts` (`defineSidecar({ of, locales, assets })`), and `src/assets/<locale>/` files replacing the fragment's in that language |
| `../../fragments/<name>/assets/` | a fragment's files (icons), declared in its `index.ts` (`assets`), served as `web/build/fragments/<id>/assets/` |
| `web/` | the Files application's page: `main.tsx` (`startPage` with its runtime, application and first files), `styles.css` (Tailwind: the page package, the fragments, webrun-views-react), `index.html`, and `cellb-host.ts` (CellB in a Dedicated Worker) |
| `../../packages-react/core.workbench.view-shadcn/src/` (`@statewalker/core.workbench.view-shadcn`) | the platform's page: `page.tsx` (DockView, the phone stack, `startPage`), `components.tsx` (the registry: webrun-views-react's components and the platform's own types), `workbench.tsx`, `files-components.tsx`, `settings-dialog.tsx`, `vault.tsx`, `platform.ts` (the transports), `page-storages.ts` |
| `scripts/` | the application's own: `build.ts` (its folder, catalog, fragment folders and vendored files on `appBuilder`), `run.ts` (its hosts), `scenario.ts`, `phone.ts` and `processes.ts` (what each host must do); the hosts themselves, the test S3, the CellB project and its server are `@statewalker/devkit.app-shell.node/hosts` |
| `../../packages/devkit.app-shell.node/src/` (`@statewalker/devkit.app-shell.node`) | `build.ts` (`appBuilder`: the Worker, the Cloudflare deployment, the page), `ws-server.ts` (a Node server's WebSocket upgrade and bridge), `file-do-storage.ts` (Durable Object storages in files) |
| `test/` | Vitest suites; `token-types.ts` is checked by `tsc`, not run |

## What will surprise you

- **`Unknown file extension ".ts"` (`ERR_UNKNOWN_FILE_EXTENSION`):** Node is too old to strip
  types; use 24. A `SyntaxError` on TypeScript code instead means syntax that cannot be erased
  (`enum`, parameter properties); `erasableSyntaxOnly` in `tsconfig.json` flags it at typecheck.
- `Cannot find package 'esbuild' imported from …/cellb/dist/project/node-project.js`: CellB
  bundles a project's `main` with esbuild but does not depend on it; it is in `devDependencies` here.
- pnpm reports `Ignored build scripts: workerd`: the binary comes from the optional
  `@cloudflare/workerd-linux-64` package anyway, behind the package's Node wrapper, which
  `scripts/run.ts` starts in a process group of its own so a restart stops the real server too;
  `pnpm exec workerd --version` checks it.
- pnpm warns that `capnp-es` wants TypeScript 5 or 6: CellB's dependency, an optional peer; it
  does not run here.
- `workerd did not start`: something else holds port 8799.
- A panel that stays empty: web_core refused its surface. `pm.mirror.errors` in the page's console
  says why, for example `Component id 'x.y' must be a valid UAX #31 identifier` (NOTES.md §13).
- A run that prints its last step and never exits: a WebSocket or MessagePort is still open.
  workerd waits for sockets to drain before it stops, and Node stays alive for them; the runner
  closes its connections before each restart and at the end.
- `This storage is kept by a browser (…): open the app there` as an explorer row: a Browser
  Storage or a local folder is served by the page that mounted it, and no page of that browser is
  connected. A local folder after a reload says it needs access: File > Grant Folder Access Again.
- `The vault is locked: open the app in a browser and unlock it` under an S3 storage: the runtime
  woke without the storage's key, and no page of the user holds the unlocked vault. Open the app;
  it asks for the vault password when the key is needed.
- A mount added in one runtime missing from another runtime of the same user: an awake runtime
  reads the user's mounts at its next connection or wake. Reload the page.
- The browser run's tab closes in step 12, with no error: Playwright's headless shell, not
  Chrome, ran it (it closes the tab when the worker writes to a picked folder). The runner prefers
  the machine's Chrome; set `CHROME=/path` if it is elsewhere.
- A file far down a big folder that a test cannot find: the tree draws only the rows on the
  screen; scroll to it first.
- A PNG that opens as text in a `…/notes` runtime: the notes app has no image fragment, so the
  fallback editor wins. The Files app (`…/files`, the page's default) has it.
- A blank page and `WebSocket connection to 'ws://…/ws/runtime/…' failed` in the console: the
  page was served without `?host=browser`. The dev server answers the JSON API but not the view
  hub's WebSocket; only the tab's own CellB relays it.
- `S3 platform-model at http://…: SignatureDoesNotMatch (HTTP 403)` as an explorer row under an
  S3 project: the stored key is wrong. S3 Storages > Edit… takes a new one. `TypeError: Failed
  to fetch` there instead, in the tab, means the bucket's CORS refuses the page's origin.
- `(no S3 at http://127.0.0.1:9000: …; step 15 skipped)`: no endpoint answered; start RustFS.
- A command run from a menu that seems to do nothing: its failure is a notification (bottom
  right), not an exception. Commands from the JSON API throw as before.
- A JSON API call that never returns: the command is waiting for a dialog's answer. A page or an
  agent answers it (`answer` on the `workbench` object); callers without one pass the answer as an
  argument (`name`, `confirm: false`, `onClash`).
- Every run starts from empty storage (`data/` is wiped), so the scenario's `create` calls succeed.
- `browserType.launch: Executable doesn't exist at …/chromium_headless_shell-1243/…`:
  playwright-core wants a browser build that is not installed. The run then falls back to the
  machine's Chrome (`channel: "chrome"`). `CHROME=/path/to/chrome` picks one explicitly.
- `Folder "…" needs your permission again`, in the explorer after a reload: a picked folder's
  grant lasts only as long as the page. The row's Grant Access button asks again (File > Grant
  Folder Access Again asks for every folder). "Not in this browser" on the button: the folder was
  picked in another browser, whose IndexedDB holds its handle; mount it here again.
- A file changed on a mounted folder by another program shows its old text until the runtime
  sleeps: the runtime memoizes content per resource version and does not watch folders.
- `PDF viewer failed: …` in place of a PDF: the client half could not import
  `build/vendor/embedpdf/embedpdf.js`, or the bytes did not arrive. `scripts/build.ts` copies
  EmbedPDF at every build, and a page served from an old `web/build` lacks it. The first PDF
  opened loads about 7 MB (the viewer and PDFium's wasm); later ones reuse it.
- `Fragment "…" requires adapter "system.files/content", which nothing in this runtime provides` on
  `remove`: another fragment of the runtime declares it in `requires`. The runtime refuses the
  change and keeps its configuration.
