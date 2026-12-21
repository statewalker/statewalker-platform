# Notes

A notes application: browse files in the explorer, write Markdown with its preview, read PDFs,
and keep quick notes in a list. Its cross-host scenario also runs the platform's whole model
on notes runtimes, on every host the platform supports.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.notes`, "Notes", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.notes`](../../fragments/org.statewalker.notes).

**Opens on:** `system.explorer/show-explorer`, `org.statewalker.notes/show`.

**Setting defaults:** `org.statewalker.markdown/theme` `"notes-light"`.

**Hosts:** `browser`, `node`, `workerd`.
<!-- provides:end -->

Quick notes come from [`org.statewalker.notes`](../../fragments/org.statewalker.notes): its
commands add, list and remove notes (agents and MCP too), and its view lists them, following the
settings "Sort" and "Copy buttons", in the interface language. The image fragment and
[`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export) are in its
catalog, offered to add while it runs; notes-export adds an Export action to the notes view, and
exports the notes as a job (`export-slowly`, statewalker/statewalker-root#881), which
[`system.jobs`](../../fragments/system.jobs) lists, follows and cancels for the member who started
it.

Its page opens on the explorer and the notes. `node scripts/run.ts screenshots` takes its views
on the browser host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png),
[in use](tests/screenshots/2-in-use.png) (two notes in the notes view) and
[at phone width](tests/screenshots/3-phone.png). Every view is a view object of the runtime: the
explorer drawn from A2UI with the page's tree, the notes and the Markdown editor by their
fragments' client halves.

## Requires

- Node 24 (it runs the `.ts` scripts as they are) and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/notes.app^..." run build`.
- Per host of the scenario: workerd and wrangler come with its dependencies (`workerd`,
  `cloudflare`: `wrangler dev` in local mode, nothing deployed); `bun` needs Bun on the `PATH`
  (or `BUN=/path`); `browser` and `screenshots` need Chromium, the machine's Chrome or
  Playwright's (`pnpm exec playwright-core install chromium`; `CHROME=/path` picks another).

## Use

```sh
pnpm install                 # at the repository's root
pnpm --filter "@statewalker/notes.app^..." run build   # the workspace packages it imports, once and after changing them
cd apps/notes
pnpm build                   # workerd/ and web/build/
pnpm test                    # Vitest: adapter rules, runtime checks, the scenario in process
pnpm run typecheck           # tsc, including tests/token-types.ts, which must fail where marked
pnpm run lint:check          # Biome (`pnpm run lint` rewrites)
node scripts/run.ts node     # the scenario, in process (`@statewalker/core.host.node`), a project in data/node-folder
node scripts/run.ts workerd  # on workerd (src/hosts/entry-workerd.ts bundled by Rolldown), restart = process restart
node scripts/run.ts cloudflare  # the Cloudflare deployment under `wrangler dev --local`, restart = process restart
node scripts/run.ts cellb    # on CellB (loadProject over wrangler.jsonc), restart = close and reload
node scripts/run.ts bun      # CellB on Bun (devkit's cellb-server in a Bun process), restart = process restart
node scripts/run.ts browser  # CellB in a headless Chromium tab, restart = reload; then attach in two tabs
node scripts/run.ts screenshots  # its views into tests/screenshots/

node scripts/run.ts serve browser 8080   # the page for a person: http://127.0.0.1:8080/?host=browser
                                         # (all of it in the tab; ?runtime=… picks another runtime)
node scripts/run.ts serve node 8080      # the same page on the Node host: http://127.0.0.1:8080/
                                         # (kept in data/serve-node: a restart keeps users and mounts)

node scripts/build.ts cloudflare   # only the Cloudflare deployment, in cloudflare/ (below)
```

`pnpm serve`, `pnpm node`, `pnpm workerd`, `pnpm cloudflare`, `pnpm cellb`, `pnpm bun` and
`pnpm browser` are the same commands. Every run starts from empty storage (`data/` is wiped).

## Test

Its part of the cross-host scenario ([scripts/scenario.ts](scripts/scenario.ts)) runs on every
host (in process, workerd, CellB on Node, CellB on Bun, CellB in a browser tab, and the
Cloudflare deployment under `wrangler dev`; the CI jobs `notes (node)`, `notes (workerd)`,
`notes (cellb)`, `notes (bun)`, `notes (browser)` and `notes (cloudflare)`) and checks each step:

1. Three app runtimes from one **application template**: `alice/notes`, `bob/notes`, and
   `alice/research` with an overlay that adds the image fragment.
2. A resource written through the files fragment, read as `resource+html://…` and as an outline
   through the markdown fragment's adapters; memoized views recompute after a write. Content
   lives in a real `FilesApi`: `SqliteFilesApi` in the files instance's Durable Object SQLite,
   reached from the runtime through `webrun-files-rpc`.
3. Isolation: Bob's runtime of the same application has its own data.
4. **Settings by scope**: fragment default < application < user profile < workspace (app
   runtime) < Project, each answer telling where it came from.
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
    - `todo.txt` opens in the plain editor, a PNG in the image viewer, a PDF in the PDF viewer;
    - attach: a client's snapshot, and the runtime's events on its own connection.
11. **The files commands**, by URI:
    - new folder; new file (opened and revealed);
    - rename (its editor follows); move;
    - `copy-to` into the same folder (a free name, `roadmap copy.md`); duplicate;
    - `move-to` of a folder into itself, refused; delete (its editor closes);
    - write, read, stat, list; File Properties; editors-for; Open With.
12. **Projects on the host's storages**: each FilesApi backend the host registered besides
    `sqlite` (`node`, or `opfs` and `local`) gets a Project mounted, a note created and saved.
    The file is then read back the way the host sees it (`node:fs`, OPFS).
13. Sleep again: a reconnecting client gets its surfaces back resumed, an unsaved draft included,
    and the mounted Projects and their notes.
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
15. **MCP** (hosts with an edge): an agent's token, narrowed to read tools, lists and calls them.
16. **Identity and access** (hosts with an edge): attaching without a valid token is refused; a
    token narrowed to agent reads cannot write, attach or share; a viewer does not see a path the
    owner's rules hide from viewers, and reading it answers 404. The rest is tested in process
    (apps/files' `tests/access.test.ts`): roles and teams, path rules for the runtime and per
    Project, the files commands walking a caller's guarded storage, an instance's
    `access/check`, the safety net over replies and view frames, consent per runtime.
17. **Export and import**: a runtime exported with its data and imported under a new id; removed
    (the host's alarm set), then restored.
18. **The notes export as a job** (`scripts/scenario-export.ts`): notes-export installed, its
    `export-slowly` exports three notes as alice's job, a batch per step, across a restart (none
    under `wrangler dev`, statewalker-platform#442) with no batch run twice; system.jobs gives its
    progress and log, a reader catching up from a stamp; a job that pauses is cancelled at once
    and keeps no export.

The scenario prints its own step numbers, which differ from this list's in places. In the
browser run, its page first opens on the explorer and the notes; after the scenario, the notes
application in two tabs of one server runtime attaches: each page builds its own Workspace from
the runtime's snapshot, and a write in one tab reaches the other's outline. The S3 step and the
Files application's page by clicks are apps/files'.

Its `tests/` run on Node in the `ci` job:

- `tests/scenario.test.ts`: the scenario on the in-process host, every call through the edge, a
  Project in a temporary directory through the node backend.
- `tests/attach.test.ts`: a client attaches through the edge, builds its Workspace from the
  snapshot with the fragments' client halves, and another client's write reaches it as an event.
- `tests/lifecycle.test.ts`: features and fragments installed and removed, fragments added
  because another requires them, an upgrade the owner accepts, the removal window, export and
  import.
- `tests/runtime.test.ts`: a set of fragments that does not hold together is refused and not
  stored.
- `tests/notes.test.ts`: the notes fragment's commands, for agents and MCP too, and its view
  following its settings in the interface language.
- `tests/notes-export.test.ts`: notes-export installed while the runtime runs: its Export action,
  its exports kept in its own instance and shown to agents; removed, its data stays for a
  reinstall.
- `tests/notes-icons.test.ts`: every icon the notes fragments name is one the page draws.
- `tests/sidecars.test.ts`: a fragment's languages as a sidecar fragment, loaded with its
  fragment and dropped when the overlay excludes it.
- `tests/styles.test.ts`: the page's CSS has the classes the fragments' client halves use.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `tests/token-types.ts` is checked by `tsc`, not run.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 8 of 8: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.app-runtime`](../../packages/core.app-runtime), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.kernel`](../../packages/core.kernel), [`core.page.browser`](../../packages/core.page.browser), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`devkit.app-shell.node`](../../packages/devkit.app-shell.node), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Further reading

The findings of the prototype rounds that this code base began as are
[docs/platform-notes.md](../../docs/platform-notes.md), and how fragments' contracts are typed is
[docs/platform-architecture.md](../../docs/platform-architecture.md).

## The Cloudflare deployment and the bundles

**The Cloudflare deployment** (statewalker/statewalker-root#742) is generated from the catalog,
never written by hand ([core.host.workerd cloudflare.ts](../../packages/core.host.workerd/src/cloudflare.ts)):

- the app runtime's Worker, `notes` ([core.host.workerd worker.ts](../../packages/core.host.workerd/src/worker.ts)): the edge,
  `AppRuntimeDO` and `ProfileDO`, and a service binding (`FRAGMENT__<ID>`, entrypoint
  `FragmentEntrypoint`) to each fragment Worker;
- one Worker per fragment with a server half, `notes-<id, dots to hyphens>`
  ([core.host.workerd fragment-worker.ts](../../packages/core.host.workerd/src/fragment-worker.ts)): its `FragmentDO` instances, one per
  (app runtime, fragment), with no public URL (`workers_dev: false`). Its entrypoint reaches only
  instances of its own fragment.

`node scripts/build.ts cloudflare` writes each Worker's `index.js` and `wrangler.json` to
`cloudflare/<name>/`. `node scripts/run.ts cloudflare` runs all of them in one `wrangler dev`
process in local mode (no account, nothing deployed). A real deployment would run `wrangler deploy -c
cloudflare/<name>/wrangler.json` for each fragment Worker, then for the app runtime's Worker, with the
gateway's keys set as its secrets (`wrangler secret put AUTH_PUBLIC_KEY`, `AUTH_SECRET_KEY`).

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

| Path                                                                                               | What it is                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `../../docs/platform-architecture.md` | typed tokens, how fragments register adapters and commands, and how they import each other |
| `../../packages/core.kernel/src/` (`@statewalker/core.kernel`)                                     | the model, host-free: `tokens.ts`, `registry.ts`, `adaptable.ts`, `workspace.ts` (handles, URIs, views, memo), `fragment.ts` (the format, `contribute`, `checkRequires`), `runtime-api.ts` (`Settings`, `Vault`), `catalog.ts`                                                                                                |
| `../../packages/core.app-runtime/src/` (`@statewalker/core.app-runtime`)                           | the three Durable Object bodies: `runtime-cell.ts` (configuration, settings and vault adapters, the client surface), `fragment-cell.ts` (a fragment's instance), `profile-cell.ts`                                                                                                                                            |
| `../../packages/core.app-runtime/src/` (storage)                                                   | `kv.ts` (the JSON kv over DO SQLite), `files-backends.ts` (the backend registry and `sqlite`), `page-files.ts` / `page.ts` (the page's storages served to the runtime, its `./page` entry)                                                                                                                                    |
| `../../fragments/system.s3/src/backend.ts` (`@statewalker/system.s3/backend`)                      | the `s3` backend, enabled by `src/hosts/backends.ts` on every host, and a DOMParser for the SDK where there is none                                                                                                                                                                                                           |
| (package)                                                                                          | `@statewalker/core.app-runtime/access` (`packages/core.access`): session tokens (Biscuit), attenuation, the authorizer the app runtime runs (NOTES §21, §28)                                                                                                                                                                              |
| `../../packages/core.edge/src/` (`@statewalker/core.app-runtime/edge`)                                         | `edge.ts` (the one edge every host answers through: sign-in, the token check, the runtime's public methods, the content route, the WebSocket upgrades, the debug routes with `DEBUG_API`), `mcp.ts` (the runtime's `mcp`-exposed commands as an MCP server at `/mcp/<user>/<name>`, NOTES §22)                                |
| `../../packages/core.edge-peers/src/` (`@statewalker/core.edge-peers`)                             | `peers.ts` (the edge served to HTTPeers peers, `/peers/<peerId>/…` on the calling side, NOTES §23)                                                                                                                                                                                                                            |
| `../../packages/core.host.node/src/` (`@statewalker/core.host.node`)                               | `local-host.ts` (the cells in one process), `backends.ts` (the `node` files backend)                                                                                                                                                                                                                                          |
| `../../packages/core.host.workerd/src/` (`@statewalker/core.host.workerd`)                         | `worker.ts` (`runtimeWorker(catalog)`: DO shells over the edge), `fragment-worker.ts` (one fragment's Worker on Cloudflare), `cloudflare.ts` (the deployment's configurations from the catalog)                                                                                                                               |
| `../../packages/core.host.browser/src/` (`@statewalker/core.host.browser`)                         | `worker.ts` (`serveBrowserHost`: CellB in the page's Dedicated Worker, which `web/cellb-host.ts` calls), `backends.ts` (the `opfs` and `local` files backends), `folder-handles.ts`                                                                                                                                           |
| `src/hosts/`                                                                                       | the app's entries, its catalog on each host: `entry-workerd.ts`, `entry-node.ts`, `entry-browser.ts`                                                                                                                                                                                                                          |
| `../../packages/core.kernel/src/` (`@statewalker/core.kernel/a2ui`, `/client`)                     | `a2ui-messages.ts` (the platform's A2UI 1.0 builders, over webrun-views' `ui`), `a2ui-views.ts` (the `Editor` view, editor refs and head), `client-half.ts` (what a client half gets: the instance context, `draftText`)                                                                                                      |
| `../../fragments/system.files/src/code-editor.ts` (`@statewalker/system.files/code-editor`)        | CodeMirror for the editing fragments' client halves                                                                                                                                                                                                                                                                           |
| `../../packages/core.app-runtime/src/` (views)                                                     | `runtime-views.ts` (the fragments' view types on `@statewalker/webrun-views/declarative`'s hub, with what the runtime adds: callers' tokens, read-only users, connections, component ids, `socketPort`), `subscriber.ts` (a client stub for the scenario and tests)                                                           |
| `../../packages/core.page.browser/src/` (`@statewalker/core.page.browser`)                         | the page's runtime without React: transports (`platform.ts`), page storages, page actions, and the vault's client half (WebCrypto, `vaultAgent`, `pageVault`)                                                                                                                                                                 |
| `../../fragments/<id>/src/` (`@statewalker/<id>`, `@statewalker/fragment.<name>`)                  | every fragment of the catalog, a package of the repository since statewalker-root#759 (S10), with its sidecars; `scripts/build.ts` `fragmentFolder(id)` finds its folder                                                                                                                                                      |
| `application.ts`, `catalog.ts` | the notes application (its fragments, brand and setting defaults) and what its hosts run: it, its fragments and those offered to add, their sidecars |
| `../../fragments/system.files/`                                                                    | the storage behind resources, and every operation on files: opening in the editors each fragment declares (`editors.ts`), create, rename, move, copy, delete, upload, download, mounts (`operations.ts`, `ops.ts`); the text editor                                                                                           |
| `../../fragments/system.workbench/`, `explorer/`, `s3/`, `l10n/`                                   | the menus, dialogs, notifications and settings dialog; the Explorer (a tree or a list, by keys), File Properties, file panels, which run the files commands on their selection (`FileSelection`); S3 storages; the display language and the texts in it                                                                       |
| `../../fragments/<id>/src/l10n/`                                                                   | a fragment's translation sidecar, every language in one, its package's `./l10n` entry (`system.explorer.l10n`): `<locale>.json` each, `index.ts` (`defineSidecar({ of, locales, assets })`), and `assets/<locale>/` files replacing the fragment's in that language                                                           |
| `../../fragments/<name>/assets/`                                                                   | a fragment's files (icons), declared in its `index.ts` (`assets`), served as `web/build/fragments/<id>/assets/`                                                                                                                                                                                                               |
| `web/` | the Notes application's page: `main.tsx` (`startPage` with its runtime, application and first files), `styles.css` (the platform's page styles and its fragments' sources), `index.html`, and `cellb-host.ts` (CellB in a Dedicated Worker) |
| `../../packages-react/core.workbench.view-shadcn/src/` (`@statewalker/core.workbench.view-shadcn`) | the platform's page: `page.tsx` (DockView, the phone stack, `startPage`), `components.tsx` (the registry: webrun-views-react's components and the platform's own types), `workbench.tsx`, `files-components.tsx`, `settings-dialog.tsx`, `vault.tsx`, `platform.ts` (the transports), `page-storages.ts`                      |
| `scripts/` | the application's own: `build.ts` (its folder, catalog, fragment folders and vendored files on `appBuilder`, and the application as devkit's hosts run it), `run.ts` (its hosts, and attach in two tabs), `scenario.ts` (what each host must do); the hosts themselves, the test S3, the CellB project and its server are `@statewalker/devkit.app-shell.node/hosts` |
| `../../packages/devkit.app-shell.node/src/` (`@statewalker/devkit.app-shell.node`)                 | `build.ts` (`appBuilder`: the Worker, the Cloudflare deployment, the page), `ws-server.ts` (a Node server's WebSocket upgrade and bridge), `file-do-storage.ts` (Durable Object storages in files)                                                                                                                            |
| `tests/` | Vitest suites; `token-types.ts` is checked by `tsc`, not run |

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
- `workerd did not start`: workerd never answered on the free port it was given; its own output,
  above the message, says why. `… is served by another process` means another process took that
  port between the moment it was found free and workerd's start: run it again.
- A panel that stays empty: web_core refused its surface. `pm.mirror.errors` in the page's console
  says why, for example `Component id 'x.y' must be a valid UAX #31 identifier` ([platform-notes.md](../../docs/platform-notes.md) §13).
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
  fallback editor wins (`install org.statewalker.image` adds it). The files application (apps/files)
  has it.
- A blank page and `WebSocket connection to 'ws://…/ws/runtime/…' failed` in the console: the
  page was served without `?host=browser`. The dev server answers the JSON API but not the view
  hub's WebSocket; only the tab's own CellB relays it.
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
