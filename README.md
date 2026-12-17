# statewalker-platform

## What it is

The StateWalker platform: the fragment model, the app runtime, the platform's fragments and the page that draws them. It holds two lines:

- **The platform model** (statewalker/statewalker-root#747, #759, #836): the core packages in `packages/core.*` and `packages-react/`, the fragments in `fragments/system.*` and `fragments/org.statewalker.*`, and [apps/platform-model](apps/platform-model), the application that runs them on every host (Node, workerd, CellB on Node and in the browser, Cloudflare). The core is a fixed list (statewalker-root ADR `subjects/platform/adr/2026-12-17-minimal-core.md`); everything else is a fragment. Every module has a README in one template (Provides, Requires, Use, Test), and `tests/architecture.test.ts` checks the layout, the names, the core's boundary and the map below.
- **The old line**, which statewalker/statewalker-root#760 retires as #763 moves its applications onto the model: `kernel-legacy.core`, `client.core`, `app-shell.*`, `fragment-build.*`, `host-*`, `platform.*`, `workspace.core` 0.9, the old `system.*` fragments (those with a `fragment.jsonc`), and `system-legacy.*`. It has no application left: `notes`, `assistant` and `sandbox` run on the platform as apps/platform-model's `notesApp`, `assistantApp` and `sandboxApp` (statewalker/statewalker-root#831, #847, #848; `template` is rebuilt on it, #845). `packages-attic/` holds published packages nothing here uses any more.

Nothing in `packages/` renders UI or depends on React; `packages-react/` holds the React packages, and a fragment's React client half is its `client/` folder.

## The platform's modules

<!-- repo-map:begin (node scripts/repo-map.mjs) -->
**The core** (ADR minimal-core: what every application needs and no fragment can provide):

- [`@statewalker/core.kernel`](packages/core.kernel): The platform's model: the fragment format and its checks, typed tokens and keys, the registry of contributions, the workspace of projects and resources, the catalog and the app runtime's API.
- [`@statewalker/core.access`](packages/core.access): Tokens and the authorizer of the platform: Biscuit session tokens minted at the edge, attenuated by their holders, verified and decided in the app runtime against one request's facts (runtime, owner, operation, level, command, access list), and profile writes allowed to the owner's own token only.
- [`@statewalker/core.a2ui`](packages/core.a2ui): A2UI for the platform: the messages fragments build their surfaces with (text, rows, fields, buttons bound to view objects and commands), the shared view types such as the editor, and the contract of a fragment's client half (its context, components and instances).
- [`@statewalker/core.app-runtime`](packages/core.app-runtime): The app runtime: the runtime, fragment-instance and profile cells (Durable Objects on every host), the RPC each cell kind answers, and the runtime's view hub on @statewalker/webrun-views.
- [`@statewalker/core.edge`](packages/core.edge): The platform's one edge, host-free: sign-in (the development issuer), the gateway's token check, the app runtime's public methods, the content route, the WebSocket upgrades and the runtime's MCP server, every host answering through it.
- [`@statewalker/core.host.node`](packages/core.host.node): The in-process host on Node: the app runtime's cells in one process, over stand-ins for Durable Object storage (node:sqlite), for fast runs, development servers and tests (`localHost(catalog)`); and `./backends`, the Node files backend (a project in a directory of the machine).
- [`@statewalker/core.host.workerd`](packages/core.host.workerd): The Worker hosts (workerd, CellB, Cloudflare): `runtimeWorker(catalog)`, the app runtime's Worker with its three Durable Object classes and the edge as its fetch; `fragmentWorker(fragment)`, one fragment's Worker on Cloudflare; and `cloudflareConfig(catalog)`, the deployment's wrangler configurations generated from the catalog.
- [`@statewalker/core.host.browser`](packages/core.host.browser): What a browser host adds (CellB in a Dedicated Worker): `./backends`, the `opfs` and `local` files backends (OPFS, and folders the user picked on the page), and `folderHandles`, the picked folders' handles in IndexedDB, shared by the page and the worker.
- [`@statewalker/core.page.browser`](packages/core.page.browser): The page's runtime without React: how a page reaches its app runtime on each host (the JSON API, the view hub, the content route), the storages it holds and serves to the runtime, its page actions, and the vault's client half (WebCrypto).
- [`@statewalker/core.workbench.view-shadcn`](packages-react/core.workbench.view-shadcn): The platform's page renderer: the workbench chrome (menu bar, dialogs, notifications, settings), DockView or the phone stack, and the components fragments' client halves give, drawn with @statewalker/webrun-views-react and shadcn/ui over @statewalker/core.page.browser.
- [`@statewalker/ui.view.shadcn`](packages-react/ui.view.shadcn): Shadcn/ui primitives and the cn() class-merging helper, one package for the platform's page renderer and the fragments' React client halves.

**Other platform libraries** (not core: `core.edge-peers` becomes the library of a `system.peers` fragment once statewalker/statewalker-root#834 decides peer exposure):

- [`@statewalker/core.edge-peers`](packages/core.edge-peers): The platform across HTTPeers: a host serves the edge to the mesh's members (membership checked by httpeers-access, the proven peer passed to the edge), and a peer's fetch reaches another peer's platform.

**Tooling** (family `devkit`: building and running applications, never loaded by one):

- [`@statewalker/devkit.app-shell.node`](packages/devkit.app-shell.node): The application shell on Node: the bundles of an application on the platform (`appBuilder`: its Worker for workerd and CellB, its Cloudflare deployment generated from the catalog, its page with the fragments' client halves and assets), the WebSocket upgrade and bridge a Node server uses, and Durable Object storages kept in files.

**Fragments** (`system.*` ship with the platform; `org.statewalker.*` are ours):

- [`@statewalker/fragment.assistant`](fragments/org.statewalker.assistant): The fragment `org.statewalker.assistant`: agent sessions on a fake model, whose tools are only the commands fragments expose to agents, run under the user's Allow/Ask/Block policy with approvals as dialogs, and a Chat view (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.fsm-process`](fragments/org.statewalker.fsm-process): The FSM process fragment (id `org.statewalker.fsm-process`): the process explorer's surfaces as workbench views opened per principal, and the engine's acts granted by the caller's level on the app runtime, over a stand-in engine until the real one lands.
- [`@statewalker/fragment.hello`](fragments/org.statewalker.hello): The fragment `org.statewalker.hello`: the template's fragment, to copy.
- [`@statewalker/fragment.image`](fragments/org.statewalker.image): The image fragment (id `org.statewalker.image`): views of image resources (the image itself, its size, a thumbnail), decoded with jpeg-js where no browser decodes them; no server half. Translations: de, fr, ru.
- [`@statewalker/fragment.javascript`](fragments/org.statewalker.javascript): The JavaScript fragment (id `org.statewalker.javascript`): JavaScript and TypeScript sources as views: the syntax tree (@lezer/javascript), the source without types, and a minified version.
- [`@statewalker/fragment.markdown`](fragments/org.statewalker.markdown): The Markdown fragment (id `org.statewalker.markdown`): views of Markdown resources (outline, preview), their commands, and the editor, CodeMirror beside a live preview, as its client half (`./client`). Translations: de, fr, ru.
- [`@statewalker/fragment.model-proxy`](fragments/org.statewalker.model-proxy): The fragment `org.statewalker.model-proxy`: the model provider of the assistant's sessions.
- [`@statewalker/fragment.notes`](fragments/org.statewalker.notes): The fragment `org.statewalker.notes`: quick notes kept in the fragment's own instance, a notes view following its settings (Sort, Copy buttons), commands for people, agents and MCP. Translations: fr.
- [`@statewalker/fragment.notes-export`](fragments/org.statewalker.notes-export): The fragment `org.statewalker.notes-export`: an Export action on the notes view (notes' actions point), every export kept in its own instance, an Exports view and commands for agents.
- [`@statewalker/fragment.pdf`](fragments/org.statewalker.pdf): The PDF fragment (id `org.statewalker.pdf`): opens `application/pdf` resources in a viewer, its client half, on EmbedPDF, which the page's build serves.
- [`@statewalker/fragment.planner`](fragments/org.statewalker.planner): The fragment `org.statewalker.planner`: an agent plugin only, its instructions, a `day-plan` skill and an `organizer` agent, which join every assistant session while it is installed (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.portable-text`](fragments/org.statewalker.portable-text): The rich-text fragment (id `org.statewalker.portable-text`): a Markdown file edited as rich text on Portable Text; its React client half is in `client/`, its views and contract in `src/`.
- [`@statewalker/fragment.sandbox`](fragments/org.statewalker.sandbox): The fragment `org.statewalker.sandbox`: untrusted code in an iframe on a random origin with a CellB runtime of its own, reaching the system only through a broker over a MessagePort, under the page's token narrowed to a grant (one folder, selected commands, proxied network) that is shown and empty by default.
- [`@statewalker/fragment.tally`](fragments/org.statewalker.tally): The fragment `org.statewalker.tally`: a count its server half keeps, with a view showing it, +1 and Reset (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.todos`](fragments/org.statewalker.todos): The fragment `org.statewalker.todos`: the user's todo list, kept in its instance.
- [`@statewalker/system.explorer`](fragments/system.explorer): The explorer core fragment (id `system.explorer`): the projects' files as a tree view object, its menus and keys, and the commands that reveal, refresh and collapse it. Translations: de, fr, ru.
- [`@statewalker/system.files`](fragments/system.files): The files core fragment (id `system.files`): the storage behind resources (a FilesApi per project), every files command (create, rename, copy, move, delete, upload), and the text editor as its client half; its `./code-editor` entry is CodeMirror for the editing fragments' client halves. Translations: de, fr, ru.
- [`@statewalker/system.l10n`](fragments/system.l10n): The l10n core fragment (id `system.l10n`): the runtime's language (the `system.l10n/locale` setting), the `L10n` adapter that translates a fragment's keys through the message bundles its fragments and sidecars contribute, and an asset's file in a language.
- [`@statewalker/system.s3`](fragments/system.s3): The S3 core fragment (id `system.s3`): S3 buckets (under an optional prefix) mounted as projects' files, the dialog that adds one, and the "s3" files backend (`./backend`) an application's host entries import. Translations: de, fr, ru.
- [`@statewalker/system.workbench`](fragments/system.workbench): The workbench core fragment (id `system.workbench`): the workbench and settings view objects, dialogs and notifications commands ask through the `Workbench` adapter, the theme and the language picker. Translations: de, fr, ru.
<!-- repo-map:end -->

## The old line

Its shape, until statewalker/statewalker-root#760 retires it:

```
packages/
  kernel-legacy.core                                         the old line's fragment manifests, lifecycle and extension registry (private; retired by statewalker/statewalker-root#760)
  client.core                                                the client API fragments' client halves import (private for now)
  app-shell.browser  app-shell.node                          an app's boot and start in the page; its build and launch configurations (private)
  fragment-build.core  fragment-build.node                   fragment.config.ts generator, content-hashed archives (private for now)
  host-cloudflare.core                                       the Cloudflare host: a Worker per fragment, deployed through the API (private for now)
  workspace.core                                             Workspace, files, adapters
  platform.core      platform.browser                        host capabilities as commands
packages-react/
  ui.view.shadcn                                             shadcn primitives
fragments/
  system.commands                                            the command bus, commands and keybindings points (private for now)
  system.security                                            capabilities, grants, the Allow/Ask/Block policy (private for now)
  system.agents                                              agent sessions, agent-exposed commands as tools, approvals from any view (private for now)
  system-legacy.workbench                                    the views and layouts points, the workbench model, its zones and device modes (private for now)
  system.profile                                             the user's profile on the device: layouts, kernel records, the secrets vault (private for now)
packages-attic/
  explorer.core  platform.node  webapp.*  workspace-vcs.core   published, not used by the platform
  render.*  shell.*  settings.*  mime.core  inline.*  workspace.browser  ui.view.react   the 0.9 shell line apps/platform-model replaces
apps/
  template                                                   the smallest application on the platform, to copy: a brand and one fragment, org.statewalker.hello (private)
  sandbox                                                    untrusted code in a random-origin iframe behind a broker (private)
scripts/                                                     maintenance scripts (see Reference)
tests/                                                       repository-level tests (no-React rule, release coverage)
```

The suffix says where a package runs: `.core` runs anywhere (no DOM, no Node built-ins), `.browser` needs a browser, `.node` needs Node.

Main runtime dependencies between the packages (arrows point at the dependency; some edges omitted):

```
kernel-legacy.core                                       (shared-slots only)
system.commands ─> kernel-legacy.core                    (and shared-commands)
system.security ─> system.commands, kernel-legacy.core   (and webrun-biscuit, shared-slots)
system.agents ─> system.security, system.commands, kernel-legacy.core  (and shared-slots)
system-legacy.workbench ─> kernel-legacy.core                   (client half: dockview-react, React)
system.profile ─> kernel-legacy.core, ui.view.shadcn (client)
client.core                                              (no dependencies)
app-shell.browser ─> the core fragments, client.core, kernel-legacy.core, platform.browser  (and cellb)
app-shell.node ─> kernel-legacy.core, system.commands, system.tasks, host-jobs.node  (and cellb, vite, ws)
apps/* ─> app-shell.browser, app-shell.node (dev), their fragments' packages
fragment-build.node ─> fragment-build.core ─> kernel-legacy.core  (zod, peer; tsx for the config)

platform.browser ─┐
platform.node ────┴─> platform.core ─────────────┐
workspace.browser ───────────────────────────────┤
workspace-vcs.core ──────────────────────────────┤
settings.core ───────────────────────────────────┤
explorer.core ─> mime.core ─> shell.core ─> render.core ─> workspace.core
webapp.browser ─> webapp.core ───────────────────┘
inline.core                                              (shared-* only)
```

The React packages, on top of those:

```
shell.view.react ──┬─> render.view.react                (@json-render/react)
                   ├─> render.core, shell.core
settings.view.react┼─> settings.core, shell.core
inline.view.react ─┼─> inline.core, mime.core
                   └─> ui.view.react ─> ui.view.shadcn  (Radix, Tailwind v4 classes)
                            └─> workspace.core, workspace.browser
```

| Package | What it does | npm |
| --- | --- | --- |
| [kernel-legacy.core](packages/kernel-legacy.core) | The platform kernel: an app runtime's runtime configuration (its JSON Schema and `formatVersion`) and the resolver flattening an application's features (`feature.jsonc`) into it; validates `fragment.jsonc` against its versioned JSON Schema, refuses what this host cannot run, and keeps the fragment lifecycle (installed, enabled, resolved, active per aspect) as membership in the `system:fragments:*` keyed slots, and routes extensions (static and runtime, dormant until their owner arrives, validated against the point's schema, with lazy references) to the extension points' owners. | not published yet |
| [system.commands](fragments/system.commands) | The first core fragment: declares the `commands` and `keybindings` points; calls commands declared as OpenAPI operations on the bus (input and output checked against their schemas, typed errors), and projects the opt-in `agent` and `mcp` exposures to harness tool documents and MCP tools. | not published yet |
| [system.l10n](fragments/system.l10n) | The platform model's l10n core fragment (split out of `apps/platform-model`, statewalker-root#759): the runtime's language, the `L10n` adapter over the message bundles fragments and sidecars contribute; German, French and Russian in `system.l10n.l10n-{de,fr,ru}`. | not published yet |
| [system.workbench](fragments/system.workbench) | The platform model's workbench core fragment (statewalker-root#759): the workbench and settings view objects, dialogs and notifications through the `Workbench` adapter, the theme and the language picker; translations in `system.workbench.l10n-{de,fr,ru}`. | not published yet |
| [system.files](fragments/system.files) | The platform model's files core fragment (statewalker-root#759): projects' files through the `ProjectFiles` adapter over each project's storage, the files commands (create, rename, copy, move, delete, upload) and the text editor view; translations in `system.files.l10n-{de,fr,ru}`. | not published yet |
| [system.explorer](fragments/system.explorer) | The platform model's explorer core fragment (statewalker-root#759): the projects' file tree as a view object, its menus and keys, and the commands that reveal, refresh and collapse it; translations in `system.explorer.l10n-{de,fr,ru}`. | not published yet |
| [system.s3](fragments/system.s3) | The platform model's S3 core fragment (statewalker-root#759): S3 storages (a bucket under an optional prefix) mounted as projects' files, the dialog that adds one, and the `s3` files backend (`./backend`); translations in `system.s3.l10n-{de,fr,ru}`. | not published yet |
| [fragment.markdown](fragments/org.statewalker.markdown) | The platform model's Markdown fragment (id `org.statewalker.markdown`, statewalker-root#759): a Markdown file's outline and preview, its editor (CodeMirror beside a live preview) as the `./client` half, and its commands; translations in `org.statewalker.markdown.l10n-{de,fr,ru}`. | not published yet |
| [fragment.image](fragments/org.statewalker.image) | The platform model's image fragment (id `org.statewalker.image`, statewalker-root#759): an image file's view and its decoding (JPEG through jpeg-js), and its commands; translations in `org.statewalker.image.l10n-{de,fr,ru}`. | not published yet |
| [fragment.pdf](fragments/org.statewalker.pdf) | The platform model's PDF fragment (id `org.statewalker.pdf`, statewalker-root#759): a PDF file's viewer as its client half, on EmbedPDF, which the page serves. | not published yet |
| [fragment.javascript](fragments/org.statewalker.javascript) | The platform model's JavaScript fragment (id `org.statewalker.javascript`, statewalker-root#759): a JavaScript or TypeScript file's views (syntax tree, stripped types, minified), over @lezer/javascript. | not published yet |
| [fragment.fsm-process](fragments/org.statewalker.fsm-process) | The platform model's FSM process fragment (id `org.statewalker.fsm-process`, statewalker-root#759, #783): the process explorer's surfaces as workbench views, the engine's acts granted by the caller's level, over a stand-in engine until the real one lands (statewalker-root#785, #791). | not published yet |
| [fragment.portable-text](fragments/org.statewalker.portable-text) | The platform model's rich-text fragment (id `org.statewalker.portable-text`, statewalker-root#759): a Markdown file edited as rich text on Portable Text; its React client half in `client/` (src/ stays React-free). | not published yet |
| [system-legacy.workbench](fragments/system-legacy.workbench) | The old line's core fragment (renamed from `system.workbench`, statewalker-root#759) owning the workbench: declares the `views` and `layouts` points, keeps which views exist and where the open ones are (left, right, bottom and centre zones, a layout per device mode saved in the profile; a view closes, and leaves saved layouts, when its fragment leaves), and renders them by the window's width: a dockview on a desktop, drawers on a tablet, one panel with a bottom tab bar on a phone, with the shadcn tokens; prebuilt CSS without preflight, and the tokens for fragments' CSS. | not published yet |
| [system.profile](fragments/system.profile) | The core fragment keeping the user's profile on the device: a key-value store of JSON values over Web Storage or memory, holding the workbench's layouts per device mode, and the encrypted secrets vault with its view. | not published yet |
| [client.core](packages/client.core) | The client API a fragment's client half imports by bare specifier (shared through the shell's import map): the command bus, installed by the shell at boot. | not published yet |
| [app-shell.browser](packages/app-shell.browser), [app-shell.node](packages/app-shell.node) | What every app shares (statewalker/statewalker-root#623): in the page, `startApp` and `boot` (the kernel, the core fragments, the baseline), the fragments' server halves as the launch configuration runs them, CellB's ServiceWorker and shard worker; on Node, the `app-shell` command (`build`, `launch browser\|node\|wrangler`) and `launch()` for the tests. | private |
| [fragment-build.core](packages/fragment-build.core), [fragment-build.node](packages/fragment-build.node) | Fragment authoring: `defineFragment` for `fragment.config.ts`, generating `fragment.jsonc`, the aspect files, a standard `wrangler.jsonc` and the `openapi.json` command catalogue (commands' schemas from Zod, the operations `system.commands` calls); packs the built folder into a content-hashed archive the kernel installs with no build; the `fragment-build` command. | not published yet |
| [system.security](fragments/system.security) | The core fragment that issues capabilities: declares the `capabilities` point (standing grants, system code only), issues Biscuit capabilities to agents, peers and sandboxes, and gates their command calls on the bus by deny-by-default grants and the user's Allow/Ask/Block policy, Ask suspending the call until the user answers. The user's own calls are not restricted. | not published yet |
| [system.agents](fragments/system.agents) | The core fragment running agent sessions: their tools are the `agent`-exposed commands (harness tools), each call made with a capability system.security issues to the session, under the user's Allow/Ask/Block policy; session events, modes (`default`, `read-only`), a fake model by default, and every approval raised as the workbench's dialog and notification from any view. The one core fragment that can be disabled. | not published yet |
| [host-cloudflare.core](packages/host-cloudflare.core) | The Cloudflare host: each fragment's server half is one Worker named after its id, installed, upgraded (new Durable Object migrations only), disabled and removed through the Cloudflare API with an account token read from the vault; declared fragment secrets become the Worker's Cloudflare secrets. | not published yet |
| [workspace.core](packages-attic/workspace.core) | The `Workspace`: files, projects, adapters, logging. | [@statewalker/workspace.core](https://www.npmjs.com/package/@statewalker/workspace.core) |
| [workspace.browser](packages-attic/workspace.browser) | Opens a browser directory as the workspace and keeps it across reloads. | [@statewalker/workspace.browser](https://www.npmjs.com/package/@statewalker/workspace.browser) |
| [workspace-vcs.core](packages-attic/workspace-vcs.core) | Git for a workspace project: init, add, commit, log, status, HTTP remotes. | [@statewalker/workspace-vcs.core](https://www.npmjs.com/package/@statewalker/workspace-vcs.core) |
| [platform.core](packages-attic/platform.core) | Host capabilities (pickers, downloads, clipboard, preferences, URL state) as command declarations. | [@statewalker/platform.core](https://www.npmjs.com/package/@statewalker/platform.core) |
| [platform.browser](packages-attic/platform.browser) | Browser handlers for the platform commands. | [@statewalker/platform.browser](https://www.npmjs.com/package/@statewalker/platform.browser) |
| [platform.node](packages-attic/platform.node) | Node handlers for the preference commands. | [@statewalker/platform.node](https://www.npmjs.com/package/@statewalker/platform.node) |
| [render.core](packages-attic/render.core) | Panel spec store, saved dock layout, renderer catalogs. | [@statewalker/render.core](https://www.npmjs.com/package/@statewalker/render.core) |
| [shell.core](packages-attic/shell.core) | Dock state and the show/close/focus panel commands. | [@statewalker/shell.core](https://www.npmjs.com/package/@statewalker/shell.core) |
| [mime.core](packages-attic/mime.core) | Chooses a viewer for a file by MIME type; `files:open` / `files:visualize`. | [@statewalker/mime.core](https://www.npmjs.com/package/@statewalker/mime.core) |
| [explorer.core](packages-attic/explorer.core) | File explorer state: navigation, tree, search, file commands. | [@statewalker/explorer.core](https://www.npmjs.com/package/@statewalker/explorer.core) |
| [inline.core](packages-attic/inline.core) | Types and slot for components embedded in content. | [@statewalker/inline.core](https://www.npmjs.com/package/@statewalker/inline.core) |
| [settings.core](packages-attic/settings.core) | Settings sections and their state. | [@statewalker/settings.core](https://www.npmjs.com/package/@statewalker/settings.core) |
| [webapp.core](packages-attic/webapp.core) | Web-app projects: convention detection, config, module-server cache. | [@statewalker/webapp.core](https://www.npmjs.com/package/@statewalker/webapp.core) |
| [webapp.browser](packages-attic/webapp.browser) | Serves a web-app project from a ServiceWorker with cross-origin isolation headers. | [@statewalker/webapp.browser](https://www.npmjs.com/package/@statewalker/webapp.browser) |
| [ui.view.react](packages-attic/ui.view.react) | React substrate: `mount`, `AppRoot`, the `core:views` slot, slot and adapter hooks, theme binding. | [@statewalker/ui.view.react](https://www.npmjs.com/package/@statewalker/ui.view.react) |
| [ui.view.shadcn](packages-react/ui.view.shadcn) | shadcn primitives (Radix) and the `cn()` helper. | [@statewalker/ui.view.shadcn](https://www.npmjs.com/package/@statewalker/ui.view.shadcn) |
| [shell.view.react](packages-attic/shell.view.react) | The dock: dockview-react host, `MainShell`, `ShellHeader`, `JsonPanel`. | [@statewalker/shell.view.react](https://www.npmjs.com/package/@statewalker/shell.view.react) |
| [render.view.react](packages-attic/render.view.react) | The only `@json-render/react` boundary: `<SpecRenderer spec registry>`. | [@statewalker/render.view.react](https://www.npmjs.com/package/@statewalker/render.view.react) |
| [settings.view.react](packages-attic/settings.view.react) | Settings dialog and header button. | [@statewalker/settings.view.react](https://www.npmjs.com/package/@statewalker/settings.view.react) |
| [inline.view.react](packages-attic/inline.view.react) | Renders components embedded in content. | [@statewalker/inline.view.react](https://www.npmjs.com/package/@statewalker/inline.view.react) |

`packages-attic/` holds published packages the platform itself does not use: `explorer.core`, `platform.node`, `webapp.*` and `workspace-vcs.core`, and the 0.9 shell line that `apps/platform-model` replaces (`render.*`, `shell.*`, `settings.*`, `mime.core`, `inline.*`, `workspace.browser`, `ui.view.react`; statewalker/statewalker-root#760). They keep their names and versions and are still built, tested and released, because other projects may install them from npm; nothing in the core folders may depend on them. A package leaves the attic in one of two ways: it moves to the project that uses it, or the maintainers deprecate it on npm and delete its code.

The published packages are `workspace.core`, `platform.core`, `platform.browser`, `ui.view.shadcn` and those in `packages-attic/`. Every other package, the `core.*` split packages and the `system.*` core fragments included, stays private until its name is confirmed and its first version published. The apps are private. [apps/template](apps/template) starts an application on the platform in five steps (statewalker/statewalker-root#763). The sandbox demo is apps/platform-model's `sandboxApp` with the fragment [`org.statewalker.sandbox`](fragments/org.statewalker.sandbox) (the old `apps/sandbox` was deleted, statewalker/statewalker-root#848). The files demo is apps/platform-model's `filesApp` (the old `apps/files` and its `files.core`, `files.view.react` and `file-editor.view.react` were deleted, statewalker/statewalker-root#827).

This repository is becoming the platform (statewalker-platform, specified in statewalker/statewalker-root#215), so it takes the platform's layout. `packages/` holds only UI-free, isomorphic packages: `lint:check` fails on any `react` or `react-dom` import there (a Biome rule) and on React entering without an import (`scripts/check-no-react.mjs`: `.tsx`/`.jsx` files, a tsconfig `jsx` option, React in a `package.json`); `tests/no-react-in-packages.test.ts` checks both. A core fragment's `src/` is React-free the same way (React imports and `.tsx`/`.jsx` files fail there), while its `client/` folder, the client aspect's default folder, may use React. React code goes to `packages-react/` or a fragment's `client/`, the core fragments to `fragments/` and the demos to `apps/`. The six React packages came from statewalker-shell-react (statewalker/statewalker-root#245) with their names and versions (five of them are now in the attic); the views of integration fragments (explorer, MIME viewers, workspace, web app, AI configuration) stay there for now.

Dependencies from outside the repository, by package: `@statewalker/shared-adapters`, `shared-baseclass`, `shared-commands`, `shared-logger`, `shared-logger-pino`, `shared-registry`, `shared-slots`; `@statewalker/webrun-files` and its `-browser`, `-node`, `-mem`, `-composite` backends, `webrun-builder`, `webrun-modules`; `@statewalker/webrun-site-builder`, `webrun-site-host`; `@statewalker/vcs-*` (used by `workspace-vcs.core`); `semver`, `jsonc-parser` and `@cfworker/json-schema` (used by `kernel-legacy.core`; the last also by `system.commands`); `vite`, `tailwindcss` with `@tailwindcss/cli`, and `playwright` (the build and browser tests of the old apps; the CLI also builds `system.workbench`'s CSS); `@statewalker/webrun-biscuit` (used by `system.security`).

## How to run it

Requirements: Node 24 and pnpm 10 through corepack (the version is pinned in `packageManager`).

1. `corepack enable`
2. `pnpm install`
3. `pnpm run build` — builds every package's `dist/` with tsdown, dependencies first.
4. `pnpm run test` — vitest in every package.
5. `pnpm run typecheck` — `tsc --noEmit` in every package. Needs step 3 (see below).
6. `pnpm run lint:check` and `pnpm run format:check` — Biome, as CI runs them. `pnpm run lint` and `pnpm run format` apply the fixes.

To work on one package: `pnpm --filter @statewalker/platform.browser test` (or `build`, `typecheck`, `test:watch` where the package defines it).

## Why it is the way it is

### No UI code in the kernel

State and behaviour live in `packages/`; React views live in the `*.view.react` packages of `packages-react/`, which depend on them. Because of that split, every package is tested with vitest in Node (`packages/`) or jsdom (`packages-react/`), without a browser.

### Packages publish built code and their sources

Each package's `exports` point at `dist/` (JavaScript plus `.d.ts`, built by tsdown without bundling), and also carry a `source` condition that points at `src/*.ts`. `src/` is in `files`, so the sources ship to npm too. Consumers get plain JavaScript; tools that resolve the `source` condition, such as the vitest configs here, run against TypeScript without a build.

### Fragments talk through commands and slots, not imports

Most `.core` packages export a `./fragment` entry (an `init(ctx)` for the retired `backbone.*` loader, still on npm) and communicate through the workspace's `Commands` bus (`@statewalker/shared-commands`) and slots (`@statewalker/shared-slots`). A fragment can be replaced, or run without its UI, as long as someone answers the same commands.

## What will surprise you

- **`pnpm run typecheck` fails on a fresh clone** with `TS2307: Cannot find module '@statewalker/workspace.core' or its corresponding type declarations`. `tsc` reads sibling packages' types from their `dist/`, which only exists after `pnpm run build`. Tests do not have this problem, because vitest resolves the `source` condition.
- **A command that never returns.** Every command declared here uses the `silent` dispatch policy: if no fragment handles the command when it is called, the promise never settles and nothing is logged. Check that the fragment that handles it is in the manifest and starts first.
- **`pnpm run lint:check` prints warnings.** Accessibility rules are set to `warn` in `biome.json`; warnings do not fail the check.
- **The `./styles` entries of the React packages are CSS only.** They have no types by design; `.attw.json` tells attw (CI's `package-checks`) to skip them. Tailwind v4 in the consuming app picks up the classes through each `styles.css`'s `@source` globs.
- `turbo.json` exists, but the root scripts use `pnpm -r`, which already runs packages in dependency order.

## Reference

### Commands

| Command | Does |
| --- | --- |
| `pnpm run build` | `pnpm -r run build` (tsdown) |
| `pnpm run test` | `pnpm -r run test` (vitest) |
| `pnpm run typecheck` | `pnpm -r run typecheck` (`tsc --noEmit`) |
| `pnpm run lint` / `lint:check` | `biome check --write .` / `biome check .` |
| `pnpm run format` / `format:check` | `biome format --write .` / `biome format .` |
| `pnpm changeset` | Record a version bump and changelog entry for your change. |

`scripts/scaffold-substrate.sh` creates empty package skeletons and is not needed for normal work.

### Conventions

- Workspace packages refer to each other with `workspace:^`. External versions come from the catalog in `pnpm-workspace.yaml` (`catalog:`).
- Biome 2 formats and lints everything (2 spaces, double quotes, 100 columns).

### Releases

Merging the version pull request publishes (`.github/workflows/ci.yml`, jobs `version`, `pack` and `publish`). `pack` walks `packages/`, `packages-react/`, `packages-attic/` and `fragments/`; `tests/release-coverage.test.ts` fails when a public package sits where neither the workspace globs nor that loop reach. After CI passes on `main`, the `version` job adds changesets for packages whose packed contents differ from npm's `latest` and opens or updates a "chore: version packages" pull request that applies all pending changesets; merging it packs what npm lacks, and `publish` uploads it with npm trusted publishing and provenance and tags a GitHub release per package. To choose the bump or the changelog text yourself, add a changeset with `pnpm changeset` in your pull request.

One-time set-up: npm's trusted publisher for each package names this repository, `ci.yml` and the `npm` environment (only `main`, no required reviewers); the `statewalker-release` GitHub App opens the version pull request, so its checks run. A package npm has never seen fails `publish` with a 404 until its first version is published by hand.

### License

MIT, see [LICENSE](LICENSE).
