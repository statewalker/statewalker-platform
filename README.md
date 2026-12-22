# statewalker-platform

## What it is

The StateWalker platform: the fragment model, the app runtime, the platform's fragments and the page that draws them. It holds:

- **The platform model** (statewalker/statewalker-root#747, #759, #836): the core packages in `packages/`, the fragments in `fragments/system.*` and `fragments/org.statewalker.*`, and the applications in [apps/](apps), each a configuration of fragments in a folder of its own, with its hosts (Node, workerd, CellB on Node, on Bun and in the browser, Cloudflare) and its tests (statewalker-platform#338). The core is a fixed list (statewalker-root ADR `subjects/platform/adr/2026-12-17-minimal-core.md`); everything else is a fragment. `tests/architecture.test.ts` checks the layout, the names, the core's boundary and the map below, and that the kit, the page's renderer and the fragments' client halves use logical CSS (`ms-`, `ps-`, `text-start`, never `ml-`, `pl-`, `text-left`: right-to-left languages, statewalker/statewalker-root#914), with an exception list that only shrinks.
- **A README per module** in one template ([docs/module-readme.md](docs/module-readme.md)): what it is for, then Provides, Requires, Use (with an example), Test and Layer. A fragment's commands, views, menus, keys and settings, an application's fragments and hosts, and every module's layer are generated from the code (`pnpm run docs`); `tests/module-docs.test.ts` checks every README against the template and the code (statewalker/statewalker-root#895).
- **No retired code.** The old line and the packages the platform model replaced are deleted; the published ones keep their versions on npm for outside projects (statewalker/statewalker-root#760), and `tests/retired.test.ts` keeps them gone. statewalker-fsm's engine is pinned in `vendor/statewalker-fsm` until its first release (statewalker/statewalker-root#785).

![What the platform gives: people reach the app runtime over A2UI and AI agents over MCP, through the same commands and views; the app runtime, one Durable Object per user and app, holds your context (files, data, settings, members); each fragment provides run-time adapters that call its own Durable Object, with its own storage, over RPC; the same code runs in a browser tab, on a server, in a mesh of peers and on Cloudflare](docs/diagrams/benefits.svg)

People and AI agents work in one app runtime, on one context; each fragment brings its run-time adapters and a Durable Object of its own. [docs/architecture.md](docs/architecture.md) describes every part and how they talk.

Only a package whose aspect starts with `view-` (`core.workbench.view-shadcn`) renders UI or depends on React; every other package in `packages/` is UI-free, and a fragment's React client half is its `client/` folder.

## The platform's modules

[docs/modules.md](docs/modules.md) explains each module: what it means, what it provides and requires, its entry points, and who uses it (read from the imports). The map below lists them.

<!-- repo-map:begin (node scripts/repo-map.mjs) -->
**The core** (ADR minimal-core: what every application needs and no fragment can provide):

- [`@statewalker/core.kernel`](packages/core.kernel): The platform's model: the fragment format and its checks, typed tokens and keys, the registry of contributions, the workspace of projects and resources, the catalog and the app runtime's API; how a fragment describes its views (`./a2ui`) and the contract of its client half (`./client`).
- [`@statewalker/core.app-runtime`](packages/core.app-runtime): The app runtime: the runtime, fragment-instance and profile cells (Durable Objects on every host), the RPC each cell kind answers, the runtime's view hub on @statewalker/webrun-views, its tokens and authorizer (./access) and the platform's one edge (./edge).
- [`@statewalker/core.host.node`](packages/core.host.node): The in-process host on Node: the app runtime's Durable Objects on CellB in this process (`createCellRuntime`), their storage in memory or in a data directory, alarms kept across a restart, for fast runs, development servers and tests (`localHost(catalog)`, with its test helpers on top); and `./backends`, the Node files backend (a project in a directory of the machine).
- [`@statewalker/core.host.workerd`](packages/core.host.workerd): The Worker hosts (workerd, CellB, Cloudflare): `runtimeWorker(catalog)`, the app runtime's Worker with its three Durable Object classes and the edge as its fetch; `fragmentWorker(fragment)`, one fragment's Worker on Cloudflare; `workerdConfig`, the config.capnp `workerd serve` runs a Worker from, with workerd's Workflows engine for its Workflows; and `cloudflareConfig(catalog)`, the deployment's wrangler configurations generated from the catalog, its fragments' Workflows declared.
- [`@statewalker/core.host.browser`](packages/core.host.browser): The browser host: CellB in the page's Dedicated Worker running the application's Worker (`./worker`, `serveBrowserHost`), `./backends`, the `opfs` and `local` files backends (OPFS, and folders the user picked on the page), and `folderHandles`, the picked folders' handles in IndexedDB, shared by the page and the worker.
- [`@statewalker/core.page.browser`](packages/core.page.browser): The page's runtime without React: how a page reaches its app runtime on each host (the JSON API, the view hub, the content route), the storages it holds and serves to the runtime, its page actions, and the vault's client half (WebCrypto).
- [`@statewalker/core.workbench.view-shadcn`](packages/core.workbench.view-shadcn): The platform's page renderer: the workbench chrome (menu bar, dialogs, notifications, settings), DockView or the phone stack, and the components fragments' client halves give, drawn with @statewalker/webrun-views-react and shadcn/ui over @statewalker/core.page.browser.
- [`@statewalker/core.ui.view-shadcn`](packages/core.ui.view-shadcn): Shadcn/ui primitives and the cn() class-merging helper, one package for the platform's page renderer and the fragments' React client halves.

**Other platform libraries** (not core: `core.edge-peers` becomes the library of a `system.peers` fragment once statewalker/statewalker-root#834 decides peer exposure):

- [`@statewalker/core.edge-peers`](packages/core.edge-peers): The platform across HTTPeers: a host serves the edge to the mesh's members (membership checked by httpeers-access, the proven peer passed to the edge), and a peer's fetch reaches another peer's platform.

**Tooling** (family `devkit`: building and running applications, never loaded by one):

- [`@statewalker/devkit.app-shell.node`](packages/devkit.app-shell.node): The application shell on Node: the bundles of an application on the platform (`appBuilder`: its Worker for workerd and CellB, its Cloudflare deployment generated from the catalog, its page with the fragments' client halves and assets), the WebSocket upgrade and bridge a Node server uses, and the hosts an application's cross-host scenario runs on (`./hosts`: Node, workerd, Cloudflare under wrangler, CellB on Node and on Bun, CellB in a headless Chromium) with the helpers its scenario shares.

**Fragments** (`system.*` ship with the platform; `org.statewalker.*` are ours):

- [`@statewalker/fragment.assistant`](fragments/org.statewalker.assistant): The fragment `org.statewalker.assistant`: agent sessions on statewalker-ai's harness (system.agents), whose tools are only the commands fragments expose to agents, run under the user's Allow/Ask/Block policy with approvals as dialogs, and a Chat view (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.build`](fragments/org.statewalker.build): The fragment `org.statewalker.build`: the build system builder fragments contribute to (one `Builder` per build kind, statewalker-root#859): incremental, resumable builds on webrun-builder, triggered by the project change stream, each builder's state in its own instance, output to the manifest's output folder, a Problems view per member, progress through notifications and status. Translations: de, fr, ru.
- [`@statewalker/fragment.build-astro`](fragments/org.statewalker.build-astro): The fragment `org.statewalker.build-astro`: a builder of Astro sites (statewalker-root#859): an Astro project built from its sources into Astro's Cloudflare output (wrangler.json, one Worker module, the client files) in the manifest's output folder, by cellb.dev's astro-builder (vendored) with Astro's compiler as WebAssembly: in a Worker its host's Worker Loader loads (workerd, Cloudflare, CellB), else, on a host that trusts its projects' writers, in its own realm (Node, a cross-origin isolated page). Translations: de, fr, ru.
- [`@statewalker/fragment.build-bundle`](fragments/org.statewalker.build-bundle): The fragment `org.statewalker.build-bundle`: a builder of server bundles (statewalker-root#859): a project's entry module bundled with its imports by webrun-bundler on esbuild-wasm into the manifest's output folder, rebuilt when a file it read changes, esbuild's errors as problems. Translations: de, fr, ru.
- [`@statewalker/fragment.build-modules`](fragments/org.statewalker.build-modules): The fragment `org.statewalker.build-modules`: a builder of client modules (statewalker-root#859): each TypeScript, JSX or JavaScript source of a project transformed on its own by webrun-modules into an ES module a browser loads (imports pointed at the built `.js`, packages at a CDN), other files copied, into the manifest's output folder; a syntax error as a problem. Translations: de, fr, ru.
- [`@statewalker/fragment.build-notebooks`](fragments/org.statewalker.build-notebooks): The fragment `org.statewalker.build-notebooks`: a builder of notebooks (statewalker-root#859): each Markdown or Observable Notebook Kit notebook of a project compiled by @statewalker/notebook-build into a page that runs its cells in the browser (npm imports and the runtime from a CDN), other files copied, into the manifest's output folder; a notebook that does not compile as a problem. Translations: de, fr, ru.
- [`@statewalker/fragment.chat`](fragments/org.statewalker.chat): The fragment `org.statewalker.chat`: many agent sessions, each turn run through the assistant (its tools, policy, approvals, plugins and model provider), a Sessions view and a view per session drawn by its React client half (sandclaw's chat-mini, statewalker-platform#313). Translations: de, fr, ru.
- [`@statewalker/fragment.doc-versions`](fragments/org.statewalker.doc-versions): The fragment `org.statewalker.doc-versions`: versioned documents, a document (.docx, .odt and other ZIP formats) taken apart into its parts, each version a commit of them in a hidden repository of its instance; versions listed, compared part by part and reconstructed, for people, agents and MCP, and a versions view drawn by its React client half (statewalker-root#863). Translations: de, fr, ru.
- [`@statewalker/fragment.file-sync`](fragments/org.statewalker.file-sync): The fragment `org.statewalker.file-sync`: a project shared with a peer of an HTTPeers mesh and kept in sync by git (org.statewalker.git's push and pull through `GitMesh`), each share bound to its peer and its grant, and a Sync view per member (statewalker-root#861). Translations: de, fr, ru.
- [`@statewalker/fragment.fsm-process`](fragments/org.statewalker.fsm-process): The FSM process fragment (id `org.statewalker.fsm-process`): the process explorer's surfaces as workbench views opened per principal, drawn by its React client half on the shadcn kit, and the engine's acts granted by the caller's level on the app runtime, on statewalker-fsm's engine (`@statewalker/fsm.process`, pinned) in the fragment's instance: its storage, its alarm and its lock. Translations: de, fr, ru.
- [`@statewalker/fragment.git`](fragments/org.statewalker.git): The fragment `org.statewalker.git`: a project's history in its own `.git` on webrun-vcs (status, diff, commit, log, branches, restore, push and pull over smart HTTP and HTTPeers), and checkpoints before agent runs in a hidden repository of its instance (statewalker-root#858). Translations: de, fr, ru.
- [`@statewalker/fragment.hello`](fragments/org.statewalker.hello): The fragment `org.statewalker.hello`: the template's fragment, to copy.
- [`@statewalker/fragment.image`](fragments/org.statewalker.image): The image fragment (id `org.statewalker.image`): views of image resources (the image itself, its size, a thumbnail), decoded with jpeg-js where no browser decodes them; no server half. Translations: de, fr, ru.
- [`@statewalker/fragment.javascript`](fragments/org.statewalker.javascript): The JavaScript fragment (id `org.statewalker.javascript`): JavaScript and TypeScript sources as views: the syntax tree (@lezer/javascript), the source without types, and a minified version.
- [`@statewalker/fragment.markdown`](fragments/org.statewalker.markdown): The Markdown fragment (id `org.statewalker.markdown`): views of Markdown resources (outline, preview), their commands, and the editor, CodeMirror beside a live preview, as its client half (`./client`). Translations: de, fr, ru.
- [`@statewalker/fragment.matrix`](fragments/org.statewalker.matrix): The fragment `org.statewalker.matrix`: a Matrix view that frames the browser Matrix client of cellb.dev's apps/matrix on its own origin, pointed at a Matrix homeserver on CellB that the fragment does not run (statewalker-root#1039). Translations: de, fr, ru.
- [`@statewalker/fragment.notes`](fragments/org.statewalker.notes): The fragment `org.statewalker.notes`: quick notes kept in the fragment's own instance, a notes view following its settings (Sort, Copy buttons), commands for people, agents and MCP. Translations: fr.
- [`@statewalker/fragment.notes-export`](fragments/org.statewalker.notes-export): The fragment `org.statewalker.notes-export`: an Export action on the notes view (notes' actions point), every export kept in its own instance, an Exports view and commands for agents; a long export runs as a job, a batch per step, followed and cancelled through system.jobs. Translations: de, fr, ru.
- [`@statewalker/fragment.pdf`](fragments/org.statewalker.pdf): The PDF fragment (id `org.statewalker.pdf`): opens `application/pdf` resources in a viewer, its client half, on EmbedPDF, which the page's build serves.
- [`@statewalker/fragment.peershare`](fragments/org.statewalker.peershare): The fragment `org.statewalker.peershare`: local HTTP services shared with invited Guests over an HTTPeers mesh whose hub is the Sharer's page, each member's Sharer (a name and the Services) kept in its instance, a Sharer view and a Guest view, each Service in an isolated session origin of its own (sandclaw's PeerShare, statewalker-platform#326). Translations: de, fr, ru.
- [`@statewalker/fragment.planner`](fragments/org.statewalker.planner): The fragment `org.statewalker.planner`: an agent plugin only, its instructions, a `day-plan` skill and an `organizer` agent, which join every assistant session while it is installed (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.portable-text`](fragments/org.statewalker.portable-text): The rich-text fragment (id `org.statewalker.portable-text`): a Markdown file edited as rich text on Portable Text; its React client half is in `client/`, its views and contract in `src/`.
- [`@statewalker/fragment.preview`](fragments/org.statewalker.preview): The fragment `org.statewalker.preview`: a project's build output served on a session origin of its own (PeerShare's session shell), framed in a member's preview view that reloads when the output changes (statewalker-root#859). Translations: de, fr, ru.
- [`@statewalker/fragment.sandbox`](fragments/org.statewalker.sandbox): The fragment `org.statewalker.sandbox`: untrusted code in an iframe on a random origin with a CellB runtime of its own, reaching the system only through a broker over a MessagePort, under the page's token narrowed to a grant (one folder, selected commands, proxied network) that is shown and empty by default.
- [`@statewalker/fragment.search`](fragments/org.statewalker.search): The fragment `org.statewalker.search`: full-text search of the projects' files on statewalker-search's indexer (SQLite FTS5 in the fragment instance's own storage), one index per project, fed by the change stream and filtered per caller, its search a command for views, people and agents, and a search view drawn by its React client half (statewalker-root#862). Translations: de, fr, ru.
- [`@statewalker/fragment.tally`](fragments/org.statewalker.tally): The fragment `org.statewalker.tally`: a count its server half keeps, with a view showing it, +1 and Reset (the assistant application, statewalker-root#847).
- [`@statewalker/fragment.todos`](fragments/org.statewalker.todos): The fragment `org.statewalker.todos`: the user's todo list, kept in its instance.
- [`@statewalker/fragment.typescript`](fragments/org.statewalker.typescript): The fragment `org.statewalker.typescript`: TypeScript's language service over a project's files as the caller sees them (symbols, diagnostics, completions, quick info, definitions), its commands for people, editors, agents and MCP, and the TypeScript editor, CodeMirror with completions, problems and hover from it, as its client half (statewalker-root#860). Translations: de, fr, ru.
- [`@statewalker/fragment.wiki`](fragments/org.statewalker.wiki): The fragment `org.statewalker.wiki`: every top-level folder of a project is a wiki, its sections (of its Markdown and text files) in the search fragment's index (statewalker-root#862), searched and asked with cited answers, its search an agent tool, and a wiki viewer drawn by its React client half (sandclaw's wiki.core and wiki-viewer, statewalker-platform#313). Translations: de, fr, ru.
- [`@statewalker/system.agents`](fragments/system.agents): The agents core fragment (id `system.agents`): statewalker-ai's agent harness (Flue's loop, pi-ai's model connectors) bound in the application's Worker as Durable Objects, given the runtime's members, its files under the path rules for agents, and the owner's model settings and vault key; a member's agent session, sent to, read and started anew by the assistant.
- [`@statewalker/system.explorer`](fragments/system.explorer): The explorer core fragment (id `system.explorer`): the projects' files as a tree view object, its menus and keys, and the commands that reveal, refresh and collapse it. Translations: de, fr, ru.
- [`@statewalker/system.files`](fragments/system.files): The files core fragment (id `system.files`): the storage behind resources (a FilesApi per project), every files command (create, rename, copy, move, delete, upload), and the text editor as its client half; its `./code-editor` entry is CodeMirror for the editing fragments' client halves. Translations: de, fr, ru.
- [`@statewalker/system.jobs`](fragments/system.jobs): The jobs core fragment (id `system.jobs`): the app runtime's jobs (fragments' Workflows started through `ctx.jobs`) for people, agents and MCP: list, follow (progress, the log from a stamp, the result) and cancel, each as its starter or an admin; a Jobs list and a job view per member, drawn by its React client half; the starter notified when a job ends. Translations: de, fr, ru.
- [`@statewalker/system.l10n`](fragments/system.l10n): The l10n core fragment (id `system.l10n`): the runtime's language (the `system.l10n/locale` setting), the `L10n` adapter that translates a fragment's keys through the message bundles its fragments and sidecars contribute, and an asset's file in a language. Translations: de, fr, ru.
- [`@statewalker/system.peers`](fragments/system.peers): The peers core fragment (id `system.peers`): which peers of an HTTPeers mesh may reach a runtime (a list its own instance keeps, the runtime's `Peers` adapter, the admin commands that change it), and the host's HTTPeers transport (`./host`, its library @statewalker/core.edge-peers).
- [`@statewalker/system.s3`](fragments/system.s3): The S3 core fragment (id `system.s3`): S3 buckets (under an optional prefix) mounted as projects' files, the dialog that adds one, and the "s3" files backend (`./backend`) an application's host entries import. Translations: de, fr, ru.
- [`@statewalker/system.workbench`](fragments/system.workbench): The workbench core fragment (id `system.workbench`): the workbench and settings view objects, dialogs and notifications commands ask through the `Workbench` adapter, the theme and the language picker. Translations: ar, de, fr, ru.
<!-- repo-map:end -->

The published packages are the core packages and `devkit.app-shell.node`, which share one version, and the `system.*` fragments except `system.peers`, each on its own version (statewalker/statewalker-root#952; `tests/release-coverage.test.ts` holds the list). `core.ui.view-shadcn` was `ui.view.shadcn` up to 0.1.5. A new name's first version is published by hand (statewalker/statewalker-root#644). `core.edge-peers`, `system.peers` and every `fragment.*` package stay private until something outside this repository needs them. The apps are private. [apps/template](apps/template) starts an application on the platform in five steps.

Only a package whose aspect starts with `view-` may use React (`core.workbench.view-shadcn`, `core.ui.view-shadcn`); every other package in `packages/` is UI-free and isomorphic: `lint:check` fails on any `react` or `react-dom` import there (a Biome rule) and on React entering without an import (`scripts/check-no-react.mjs`: `.tsx`/`.jsx` files, a tsconfig `jsx` option, React in a `package.json`); `tests/no-react-in-packages.test.ts` checks both. A fragment's `src/` is React-free the same way, while its `client/` folder may use React. React code goes to a `*.view-*` package or a fragment's `client/`.

## How to run it

Requirements: Node 24 and pnpm 10 through corepack (the version is pinned in `packageManager`).

1. `corepack enable`
2. `pnpm install`
3. `pnpm run build` — builds every package's `dist/` with tsdown, dependencies first.
4. `pnpm run test` — vitest in every package.
5. `pnpm run typecheck` — `tsc --noEmit` in every package. Needs step 3 (see below).
6. `pnpm run lint:check` and `pnpm run format:check` — Biome, as CI runs them. `pnpm run lint` and `pnpm run format` apply the fixes.

To work on one package: `pnpm --filter @statewalker/core.kernel test` (or `build`, `typecheck`, `test:watch` where the package defines it).

## Why it is the way it is

### No UI code in the kernel

State and behaviour live in `packages/` and in fragments' `src/`; React views live in the `view-*` packages and in fragments' `client/` folders. Because of that split, every package is tested with vitest in Node (UI-free packages) or jsdom (the `view-*` packages), without a browser.

### Packages publish built code and their sources

Each package's `exports` point at `dist/` (JavaScript plus `.d.ts`, built by tsdown without bundling), and also carry a `source` condition that points at `src/*.ts`. `src/` is in `files`, so the sources ship to npm too. Consumers get plain JavaScript; tools that resolve the `source` condition, such as the vitest configs here, run against TypeScript without a build.

## What will surprise you

- **`pnpm run typecheck` fails on a fresh clone** with `TS2307: Cannot find module '@statewalker/core.kernel' or its corresponding type declarations`. `tsc` reads sibling packages' types from their `dist/`, which only exists after `pnpm run build`. Tests do not have this problem, because vitest resolves the `source` condition.
- **`pnpm run lint:check` prints warnings.** Accessibility rules are set to `warn` in `biome.json`; warnings do not fail the check.
- **The `./styles` entries of the React packages are CSS only.** They have no types by design; `.attw.json` tells attw (CI's `package-checks`) to skip them. Tailwind v4 in the consuming app picks up the classes through each `styles.css`'s `@source` globs.
- `turbo.json` exists, but the root scripts use `pnpm -r`, which already runs packages in dependency order.

## Reference

### Commands

| Command | Does |
| --- | --- |
| `pnpm run build` | `pnpm -r run build` (tsdown) |
| `pnpm run test` | `pnpm -r run test` (vitest) |
| `pnpm run typecheck` | `pnpm -r run typecheck` (`tsc --noEmit`), then `tsc -p tests` and `tsc -p site` (the site's modules and tests) |
| `pnpm run docs` | the module READMEs' generated parts (`scripts/module-docs.ts`) |
| `pnpm run lint` / `lint:check` | `biome check --write .` / `biome check .` |
| `pnpm run format` / `format:check` | `biome format --write .` / `biome format .` |
| `pnpm changeset` | Record a version bump and changelog entry for your change. |

`scripts/scaffold-substrate.sh` creates empty package skeletons and is not needed for normal work.

### Conventions

- Workspace packages refer to each other with `workspace:^`. External versions come from the catalog in `pnpm-workspace.yaml` (`catalog:`).
- Biome 2 formats and lints everything (2 spaces, double quotes, 100 columns).

### Releases

Merging the version pull request publishes (`.github/workflows/ci.yml`, jobs `version`, `pack` and `publish`). `pack` walks `packages/` and `fragments/`; `tests/release-coverage.test.ts` fails when a public package sits where neither the workspace globs nor that loop reach. After CI passes on `main`, the `version` job adds changesets for packages whose packed contents differ from npm's `latest` and opens or updates a "chore: version packages" pull request that applies all pending changesets; merging it packs what npm lacks, and `publish` uploads it with npm trusted publishing and provenance and tags a GitHub release per package. To choose the bump or the changelog text yourself, add a changeset with `pnpm changeset` in your pull request.

One-time set-up: npm's trusted publisher for each package names this repository, `ci.yml` and the `npm` environment (only `main`, no required reviewers); the `statewalker-release` GitHub App opens the version pull request, so its checks run. A package npm has never seen fails `publish` with a 404 until its first version is published by hand.

### The site

[site/](site) is platform.statewalker.com, built by the statewalker site kit (`sw-site`) and published by `.github/workflows/site.yml` (statewalker/statewalker-root#887). Its Modules section renders the READMEs of this repository in place, and its API reference reads the core packages' exports: [site/README.md](site/README.md).

### License

MIT, see [LICENSE](LICENSE).
