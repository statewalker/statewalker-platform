# Code studio

A code studio in the browser: open a project, edit its TypeScript with a language service, build
it, preview the built page, keep it in git, and let an agent change it with a checkpoint taken
first. It also builds fragments of the platform and installs them into itself while it runs. Projects can also be shared and kept in sync with peers over HTTPeers.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.code-studio`, "Code studio", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.explorer`](../../fragments/system.explorer), [`system.fragments`](../../fragments/system.fragments), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.workers`](../../fragments/org.statewalker.workers), [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`system.peers`](../../fragments/system.peers), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync).

**Opens on:** `org.statewalker.developer/start`, `system.explorer/show-explorer`, `org.statewalker.git/show`, `org.statewalker.preview/show`, `org.statewalker.chat/sessions`, `org.statewalker.build/show`, `org.statewalker.build-tests/show`.

**Hosts:** `node`, `browser`.
<!-- provides:end -->

Its fragments, by what a person does with them:

- **Files and editors:** the files and the explorer; [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), the TypeScript editor on TypeScript's language service, which is the code studio's symbol source (there is no symbol index); [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), what Markdown files and notebooks open in, and [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), their text.
- **Folders kept the same:** [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync): "Synchronize With…" in a folder's menu keeps a copy of it in another storage, both ways.
- **Builders and the previewer:** [`org.statewalker.build`](../../fragments/org.statewalker.build) with [`build-bundle`](../../fragments/org.statewalker.build-bundle) (server bundles), [`build-fragment`](../../fragments/org.statewalker.build-fragment) (fragments, each build a commit to install) and [`build-modules`](../../fragments/org.statewalker.build-modules) (client modules), [`build-notebooks`](../../fragments/org.statewalker.build-notebooks) (sites of notebooks), [`build-tests`](../../fragments/org.statewalker.build-tests) (a project's tests, after its builds), and [`org.statewalker.preview`](../../fragments/org.statewalker.preview), which shows a project's output folder on a session origin of its own.
- **Scripts:** [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts) runs a project's TypeScript files by hand, each in a Worker of its own (View, Scripts). On CellB on Node and Bun they are off until the operator sets `STATEWALKER_SCRIPTS=on`.
- **Web apps:** [`org.statewalker.workers`](../../fragments/org.statewalker.workers) runs the Worker that a project's `wrangler.json` names, with its Durable Objects, behind the project's preview, and shows its log (View, Worker). It is off where scripts are.
- **Deployments:** [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy): Run, Deploy Project makes a release of a project, its pages and its scripts, which runs apart from it with its own data (View, Deployments). "Visitors…" there opens one to people with no account, at `http://<name>.sites.localhost:<port>` on your own computer.
- **Chats:** [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant) and [`chat`](../../fragments/org.statewalker.chat): agent sessions whose tools are the commands fragments expose to agents, on statewalker-ai's harness on every host but plain Node, under the model the owner chose.
- **Outside tools:** [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers): tools of MCP servers for those agents, added by the owner for everyone or by a member for themselves (View, MCP servers).
- **Development by agents:** [`org.statewalker.developer`](../../fragments/org.statewalker.developer): how the assistant works on a project, the project's own rules (`AGENTS.md`), and one command that builds, tests and looks at the page.
- **History:** [`org.statewalker.git`](../../fragments/org.statewalker.git): the project's own `.git`, with checkpoints around every agent run in a hidden repository: **Undo** under an answer of the chat puts back the files it changed.
- **Search:** [`org.statewalker.search`](../../fragments/org.statewalker.search).
- **Wikis:** [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki) answers questions from the documents of a folder (View, Wiki), and [`org.statewalker.sites`](../../fragments/org.statewalker.sites) has the assistant write a wiki from files, checked sentence by sentence (View, Sites). A wiki can be built as a site of notebooks, with charts of its tables, previewed and deployed; an answer can be kept as one of its pages. Writing one is a job ([`system.jobs`](../../fragments/system.jobs)).
- **Collections and reports:** [`org.statewalker.collections`](../../fragments/org.statewalker.collections) names documents of any project, and a chat is held to them (View, Collections); [`org.statewalker.reports`](../../fragments/org.statewalker.reports) makes a summary, a table, a timeline or a quiz of them as a page of the project, every statement with the words it rests on (View, Reports). Office files and PDFs are read in the [Research](../research) application.
- **HTTPeers:** [`system.peers`](../../fragments/system.peers), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare) and [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync).

A Project is a folder with `.project/manifest.json` (or a declared one) in any Mount. Its natures
pick its builders: `index.html` at its root is a web page (client modules), a
`notebooks` folder is a site of notebooks, and a `wrangler.json(c)` is a Worker (a server bundle).

### Fragments installed while it runs

The Fragments view (View, Fragments) lists what the workspace runs and installs more: fragments and applications from [git repositories](../../docs/reference/fragment-repositories.md), or built here from a project. An installed fragment can have a server part, workflows and React views of its own, and may import the `/api` of every fragment listed above.

| How it runs | Installing |
| --- | --- |
| In a browser tab (`pnpm serve browser`) | Yes |
| On workerd (`pnpm serve workerd`) and Cloudflare | Yes |
| On CellB on Node or Bun (`pnpm serve cellb`) | Only when the server is started with `STATEWALKER_INSTALLS=on`: installed code there [can read the server's files](../../docs/reference/run-time-loading.md#servers-where-installing-is-off) |
| In a Node process (`pnpm serve`) | No: that host loads no code |

**Install only what you trust.** An installed fragment reads and changes everything in its workspace. One with views of its own also runs in your page as you, so it reaches your other workspaces too. The view says so before you agree.

### Its page

Its page is laid out as development environments are:

- at the start, `Explorer`, with the Git view (`Git: notes`) as a tab behind it;
- in the centre, the editors, as files open;
- at the end, `Preview` (saying there is no project yet, then the first project once it exists), with `Chats` as a tab behind it, and `Problems` below, with `Tests` behind it.

Working in it:

- **Start a project.** File, New, New Project… makes one that works from a template: a dashboard, a report, a web app with a server, a small API, scripts with a page and a schedule, or a fragment of the platform.
- **Edit and see.** The editors save by themselves, a save builds the project, and the preview takes the build: new styles in place, anything else by loading the page again where it was. While a build fails, the last page that was built stays, with the problems over it.
- **Notebooks.** A Markdown file with cells of code (`js`, `sql`, …) is a page whose cells run in the preview; the project's notebooks are a site with a menu. The site has its packages in it, and a search box; `"packages": "cdn"` leaves them on the CDN. The page stands beside its text in the editor; in the Markdown editor (**Markdown Text** in the View menu) F9 sets a breakpoint in a cell, and the Console opens an error at its line of the notebook. `builders` in its manifest names `org.statewalker.build-notebooks` when the notebooks are not in a `notebooks` folder.
- **Tests.** A project with files like `sum.test.ts` has them run by Vitest in the same tab: after each edit, once the project is built, only the files the edit reaches. A failure is in the Tests view and the Problems view, and opens at its line; the preview shows the edit all the same. A platform fragment's own tests run too, on a whole application inside the test, as they do in its repository. An agent runs them and reads what they said through the same commands.
- **With the assistant.** Ask in a chat for a notebook, a script or a change. The agent reads the guide of what it writes, changes the files, and checks: the build, the tests, and the page as your preview shows it, with what fails in it. It corrects what the check says and tells what it could not check, so keep the studio open while it works. `AGENTS.md` at a project's root holds your rules for it. "Fix with the assistant", beside a build that fails and in the Run menu, opens a chat with the errors written: you send it. Before it commits, deploys or sets a schedule it asks you: for a commit you see the message and the files. It reads a project's git history, and undoing, branches and pushing stay yours, in the Git view, unless the project's owner opens `.git` to agents with a path rule.
- **Run menu.** Run Project (Ctrl+F5), Build Project (Ctrl+Shift+B), Rebuild Project, Clean Project and Run All Tests act on the project of the file in front.
- **Code.** Go to Definition (F12), Find References (Shift+F12), Rename Symbol (F2), Format Document (Shift+Alt+F), Go to Next Problem (F8). A row of the Problems view opens its file at its line.
- **Debug.** The preview's Console shows what the page logs and what fails in it, each with its place in the sources. A breakpoint (F9, or a click beside the line's number) stops the page in the browser's developer tools, when they are open, on the TypeScript source: stepping and looking at variables happen there. Without them the page goes on, and the Console says that the line was reached.

`node scripts/run.ts from-sentence [folder]` makes an application from a sentence on the browser host, with a stand-in for a model: the start page with no model, the template's page beside the chat, and the page once the agent has changed it. It needs the network too.

`node scripts/run.ts use-page [folder]` has an agent, a stand-in for a model, use the page of a new app on the browser host: it fills in the form, sees an error put in on purpose, corrects the source and tries again, and the person stops it at the end. It needs the network, since the app's React comes from its CDN; its pictures go to the folder.

`node scripts/run.ts screenshots` takes its views at deviceScaleFactor 2 on the browser host:

- [at start](tests/screenshots/1-start.png): the explorer, the preview with no project yet and the Problems view;
- [in use](tests/screenshots/2-in-use.png): the web app written, built, committed and previewed, with `src/main.ts` open in the TypeScript editor;
- [a build that fails](tests/screenshots/3-problem.png): its problem in the editor, in the Problems view and over the last page that was built;
- [a test that fails after an edit](tests/screenshots/6-tests.png): its failure in the Tests view, open at its line, and the page with the edit;
- [a site of notebooks](tests/screenshots/7-notebooks.png): its text in the editor, its page with the cells run, and in the Preview a page whose form and cell use the script behind it;
- [a folder kept the same in another storage](tests/screenshots/5-folder-sync.png): the icon on both folders, and its box;
- [a project of scripts](tests/screenshots/6-scripts.png): the Scripts view on a script with a schedule and a run that failed, with its place in the source;
- [what its scripts keep](tests/screenshots/7-data-of-scripts.png): the Data view with a table's rows and a blob;
- [its page](tests/screenshots/8-page-of-scripts.png): a script that answers requests, open in the Preview after its form was sent;
- [a new project](tests/screenshots/14-new-project.png): its name and the template it starts from;
- [a dashboard from its template](tests/screenshots/15-dashboard.png): deployed, and open in the Preview as it was, while the project beside it goes on;
- [a wiki written from files](tests/screenshots/17-wiki.png): the Sites view, and a page with its citations and a chart of a table in the Preview; [the same page read on a phone](tests/screenshots/18-wiki-phone.png);
- [a web app with a server](tests/screenshots/20-web-app.png): its page in the Preview, its Durable Object in the editor and its Worker's log beside them;
- [a fragment of the platform](tests/screenshots/21-fragment.png): made from its template, installed in the workspace it was written in, its view open and its own tests run;
- [at phone width](tests/screenshots/4-phone.png), with [a deployed dashboard](tests/screenshots/16-deployed-phone.png), [a Worker](tests/screenshots/22-worker-phone.png) and [the deployments](tests/screenshots/23-deployments-phone.png).

Each is drawn by its fragment's client half with the shadcn kit, or as A2UI by the platform's
renderer. The editor is CodeMirror.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/code-studio.app^..." run build`.
- `git` on the `PATH`: the scenario pushes to a bare repository served by `git http-backend` on
  the loopback ([scripts/git-server.ts](scripts/git-server.ts)), and its tests run the scenario.
- Chromium for `browser` and `screenshots`: the machine's Chrome if there is one, else
  Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- No model key: the agent's turn runs on statewalker-ai's scripted model, served by the test, in
  `tests/agents.test.ts`. Plain Node runs no agents, so the scenario has no agent step.
- `wrangler` (a dev dependency) for that test's Cloudflare host.

## Use

```sh
pnpm --filter "@statewalker/code-studio.app^..." run build   # the packages it uses, from the root
cd apps/code-studio
pnpm model            # once: the model of search by meaning, 67 MB into shipped/ (optional)
pnpm build            # workerd/ and web/build/, with esbuild.wasm and TypeScript's libraries
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test             # the application and its scenario on the Node host
pnpm node             # the scenario on the Node host, through its edge
pnpm browser          # its layout and the scenario on the browser host, in Chromium
pnpm screenshots      # its views into tests/screenshots/
# a wiki, written by a model of the tests: its scenario in a browser, and its views
AGENTS_HOSTS=browser SHOTS=tests/screenshots pnpm exec vitest run tests/wiki.test.ts
```

`pnpm serve [node|workerd|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.

To make a fragment and run it here:

1. `pnpm serve browser`, and open the address it prints.
2. Make a project with the sources of a fragment, such as [`org.statewalker.hello`](../../fragments/org.statewalker.hello), and name the builder `org.statewalker.build-fragment` in its `.project/manifest.json`.
3. Choose Run Here in the project's menu, then agree in the Fragments view.
4. Edit a source: the new build replaces the one that runs.

## Test

- `node scripts/run.ts node` and `node scripts/run.ts browser`, [scripts/code-studio.ts](scripts/code-studio.ts), run the scenario in eight steps:
  1. A web-app project opens: `.project/manifest.json`, `index.html` and `src/*.ts`. Its nature is the web page, `src/main.ts` opens in the TypeScript editor, and its symbols come from the language service.
  2. It is edited: a type error shows on the unsaved text (TS2345), and the saved fix has no problems.
  3. It builds: client modules go into `build/`, with imports pointing at `.js`, and there are no problems.
  4. It previews: the preview of `web` is built from `build/`.
  5. It commits and pushes: `git init`, a commit, a remote, a push; the bare repository's log holds the commit.
  6. It is edited again: git sees the change, the build follows the change stream, and nothing else is committed. An agent's edit after a checkpoint is in `tests/agents.test.ts`, where agents run.
  7. Its folder is kept the same in another storage: an edit is copied there, and the project's row names the copy.
  8. In the browser only: the editor's tab, and the preview's frame showing "Hi, Alice and Bob!", the edit rebuilt. Then an edit typed in the editor runs in the preview by itself, one that does not build is said over the page, and its problem opens at its line. The icon of the synchronized folder opens its box.. Last, a dashboard is made from its template by clicks and deployed, the project changes, and the deployment does not.
- `tests/new-projects.test.ts`: a new web app and a new fragment, built, tested, run and deployed, on workerd, CellB and in a tab.
- `tests/fragment-tests.test.ts`: the tests of `org.statewalker.hello` as they are in its folder, run in the studio on the same three.
- `tests/code-studio.test.ts`: its fragments, its catalog with their translations, its layout, and the scenario on the Node host.
- `tests/agents.test.ts`, on CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`) and CellB in a page (CellB on Node and workerd as it is, the others in CI's `apps` matrix; `AGENTS_HOSTS` names the hosts): the agent's turn on statewalker-ai's harness, with the owner's model and key; it writes `src/greet.ts` through `system.files/write` after the checkpoint "Before an agent run"; in a second test it writes a script, runs it, reads its error and corrects it, and asks before it sets its schedule; in a third it writes a notebook, checks it, corrects it, and asks before it commits it and before it deploys it.
- `tests/installs.test.ts`, on workerd, CellB on Node, Cloudflare (`wrangler dev`) and CellB in a page: `org.statewalker.hello` is built from a project here, runs once the owner agreed, and an edit replaces it. In the page, a second fragment draws a React view of its own.
- `tests/repositories.test.ts`, on workerd, CellB on Node and CellB in a page: a fragment and what it needs come from two repositories, are updated, go back and leave; then an application of them.
- `tests/build.test.ts`: the build makes the Worker for each host and the page, with `esbuild.wasm` and TypeScript's libraries beside it.

The `tests/` files run on Node in the `ci` job. The CI jobs `code-studio (node)` and
`code-studio (browser)` run `node scripts/run.ts node` and `node scripts/run.ts browser`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.deploy`](../../fragments/org.statewalker.deploy), [`org.statewalker.developer`](../../fragments/org.statewalker.developer), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.scripts`](../../fragments/org.statewalker.scripts), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`org.statewalker.workers`](../../fragments/org.statewalker.workers), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.fragments`](../../fragments/system.fragments), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.peers`](../../fragments/system.peers), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          codeStudioApp: its fragments, brand and layout
catalog.ts              what its hosts can run, with every fragment's translations
src/hosts/entry-worker.ts  the Worker, for every host: the runtime under its supervisor, the archive store
src/hosts/entry-*.ts    what each host adds: workerd (and Cloudflare) and CellB on Node, esbuild's WASM;
                        CellB in a tab, that and TypeScript's libraries from beside it
wrangler.jsonc          the Worker's Durable Objects, its Worker Loader and the installed fragments'
                        Workflow, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (with esbuild.wasm, TypeScript's libraries in
                        typescript/, and PeerShare's session shell for the preview's origins)
scripts/code-studio.ts  the scenario: open, edit, build, preview, commit, push, edit again,
                        copy to another storage
scripts/git-server.ts   the remote it pushes to: git's http-backend on the loopback, with CORS
scripts/run.ts          `browser`: its layout, then the scenario through the page; `node`; `serve`; `screenshots`
tests/                  the application and its scenario on the Node host; tests/screenshots/ its views
```

## Hosts

- **Node** (the CI job `code-studio (node)`): the scenario through the edge. TypeScript's libraries come from the package (`HostApp.backends`), and esbuild-wasm runs as it is.
- **Browser** (`code-studio (browser)`): the layout, then the scenario through the page, with the runtime in the tab's worker.
  - The worker fetches `esbuild.wasm` and TypeScript's libraries from beside it in the build.
  - It pushes to the loopback remote, which answers CORS. GitHub's smart HTTP does not, so a browser host can't push to GitHub.
  - The preview's frame shows the built page on its session origin.
- **workerd, CellB and Cloudflare** are not in the scenario's matrix; `tests/agents.test.ts` and `tests/installs.test.ts` run on them. They build (esbuild's WASM is a module of the Worker), but give the language service no libraries, so the TypeScript commands say so there. On Cloudflare it is one Worker, of about 39 MB uncompressed with esbuild's WASM; Cloudflare takes 64 MB.
- A workspace made by an earlier version keeps its files, settings and people. A Cloudflare deployment made as one Worker per fragment cannot be updated in place, because its fragments keep their data in Workers of their own. Deploying deletes none of them. Build under another name (`buildCloudflare("<name>")`), keep the old deployment running, and copy each workspace with `exportRuntime({ data: true })` and `importRuntime`. An export holds no people, passwords or keys, and only the data of fragments that can export theirs.
