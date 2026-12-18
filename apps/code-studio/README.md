# Code studio

The platform rebuild of cellb.dev's sandbox (statewalker/statewalker-root#860; the projects ADR's decisions 1 and 15, step 5), as a configuration of fragments. SandClaw's branding comes later. Every fragment uses the workbench's menus, dock panels, dialogs, notifications and settings. The fragments:

- **Files and editors:** the files and the explorer; [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), the TypeScript editor on TypeScript's language service, which is the code studio's symbol source (there is no symbol index); [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown).
- **Builders and the previewer:** [`org.statewalker.build`](../../fragments/org.statewalker.build) with [`build-bundle`](../../fragments/org.statewalker.build-bundle) (server bundles) and [`build-modules`](../../fragments/org.statewalker.build-modules) (client modules), and [`org.statewalker.preview`](../../fragments/org.statewalker.preview), which shows a project's output folder on a session origin of its own.
- **Chats:** [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`model-proxy`](../../fragments/org.statewalker.model-proxy) and [`chat`](../../fragments/org.statewalker.chat): agent sessions whose tools are the commands fragments expose to agents.
- **History:** [`org.statewalker.git`](../../fragments/org.statewalker.git): the project's own `.git`, with a checkpoint before every agent run in a hidden repository.
- **Search:** [`org.statewalker.search`](../../fragments/org.statewalker.search).
- **HTTPeers:** [`system.peers`](../../fragments/system.peers), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare) and [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync).

A project is a folder with `.project/manifest.json` (or a declared one) in any mount. Its natures pick its builders: `index.html` at its root is a web page (client modules), and a `wrangler.json(c)` is a Worker (a server bundle).

```sh
pnpm --filter "@statewalker/code-studio.app^..." run build   # the packages it uses, from the root
cd apps/code-studio
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm node             # the scenario on the Node host
pnpm browser          # its layout and the scenario on the browser host, in Chromium
pnpm screenshots
pnpm test
```

## Layout

```
application.ts          codeStudioApp: its fragments, brand and layout
catalog.ts              what its hosts can run, with every fragment's translations
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
                        (which sets up esbuild's WASM and TypeScript's libraries from beside it)
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (with esbuild.wasm, TypeScript's libraries in
                        typescript/, and PeerShare's session shell for the preview's origins)
scripts/code-studio.ts  the scenario: open, edit, build, preview, commit, push, an agent's edit
scripts/git-server.ts   the remote it pushes to: git's http-backend on the loopback, with CORS
scripts/run.ts          `browser`: its layout, then the scenario through the page; `node`; `serve`; `screenshots`
tests/                  the application and its scenario on the Node host; tests/screenshots/ its views
```

Its page opens on its own views (`layout` in `application.ts`), five tabs by their exact titles: `Explorer`, `Preview` (saying there is no project yet), `Git: notes`, `Chats` and `Problems`. The preview shows the first project once it exists.

## Its views

`node scripts/run.ts screenshots` takes them at deviceScaleFactor 2 on the browser host:

- [at start](tests/screenshots/1-start.png): the explorer, the preview with no project yet, the Git view of the mount, the chats and the Problems view;
- [in use](tests/screenshots/2-in-use.png): the web app written, built, committed and previewed, with `src/main.ts` open in the TypeScript editor;
- [at phone width](tests/screenshots/3-phone.png).

Each is drawn by its fragment's client half with the shadcn kit, or as A2UI by the platform's renderer. The editor is CodeMirror. Gaps seen there, each filed in statewalker-platform:

- the preview was missing from the layout until a project existed: fixed here (#395);
- the TypeScript editor's (and the text editor's) Save row is pushed below a panel's bottom edge (#396);
- the Problems view's builds table is clipped in a narrow panel (#397).

## Hosts

- **Node** (the CI job `code-studio (node)`): the scenario through the edge. TypeScript's libraries come from the package (`HostApp.backends`), and esbuild-wasm runs as it is.
- **Browser** (`code-studio (browser)`): the layout, then the scenario through the page, with the runtime in the tab's worker.
  - The worker fetches `esbuild.wasm` and TypeScript's libraries from beside it in the build.
  - It pushes to the loopback remote, which answers CORS. GitHub's smart HTTP does not, which is statewalker-platform#392.
  - The preview's frame shows the built page on its session origin.
- **workerd, CellB and Cloudflare** are not in the matrix. Their Worker entries give the builders no esbuild and the language service no libraries, so those commands say so. The Worker bundle is about 18 MB unminified, and the TypeScript fragment's own workerd test shows a minified Worker with TypeScript at 1.1 MB gzipped. Setting them up, as the fragments' workerd tests do, is a follow-up.

## What the tests show

- `node scripts/run.ts node` and `node scripts/run.ts browser`, [scripts/code-studio.ts](scripts/code-studio.ts), cover the acceptance of statewalker-root#860 in seven steps:
  1. A web-app project opens: `.project/manifest.json`, `index.html` and `src/*.ts`. Its nature is the web page, `src/main.ts` opens in the TypeScript editor, and its symbols come from the language service.
  2. It is edited: a type error shows on the unsaved text (TS2345), and the saved fix has no problems.
  3. It builds: client modules go into `build/`, with imports pointing at `.js`, and there are no problems.
  4. It previews: the preview of `web` is built from `build/`.
  5. It commits and pushes: `git init`, a commit, a remote, a push; the bare repository's log holds the commit.
  6. An agent edits it after a checkpoint. The owner's policy lets the agent write. A checkpoint "Before an agent run of alice" is taken, then the agent's `system.files/write` runs. Git sees the change, the build follows the change stream, and the agent made no commit.
  7. In the browser only: the editor's tab, and the preview's frame showing "Hi, Alice and Bob!", the agent's edit rebuilt.
- `tests/code-studio.test.ts`: its fragments, its catalog with their translations, its layout, and the scenario on the Node host.
- `tests/build.test.ts`: the build makes the Worker for each host and the page, with `esbuild.wasm` and TypeScript's libraries beside it.

## Parity with cellb.dev's sandbox

**Covered by the fragments above:**
- the file tree and the project sources (a folder, OPFS, S3) and CodeMirror, with the TypeScript language service;
- server bundles and client modules, and the static preview;
- git history with checkpoints before agent runs;
- agent sessions with a tool policy, MCP at the edge, and full-text search;
- HTTPeers (peers, PeerShare, file-sync).

**Gaps, each a follow-up in statewalker-platform:**
- a live Worker and its Durable Objects behind the preview (#381);
- the running app's console log (#382);
- Astro and notebook builders (#383);
- a new project from a template (#384);
- a folder or project as a ZIP (#385);
- Ship, a deployable folder (#386);
- publishing to a hub over HTTPeers (#387);
- per-run agent modes and folder scopes (#388);
- a real model provider and `AGENTS.md` (#389);
- delegation, Python, WASIX and budgets (#390);
- an `edit_file` patch tool and WebMCP (#391);
- git push from a browser host to GitHub (#392);
- regex search (#393);
- npm packages' types for the language service (#394).
