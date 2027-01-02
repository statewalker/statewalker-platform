# @statewalker/fragment.build

Builds Projects as their files change: builder fragments (a server bundle, client modules, an Astro site, notebooks) contribute to it, and it runs them incrementally into the project's output folder and shows their problems in a Problems view. People, agents and MCP can build, clean and read the status and problems through its commands.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.build/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `build` | Build Project | write | agent, mcp | `not-found` |
| `rebuild` | Rebuild Project | write |  | `not-found` |
| `status` | Build: Status | read | agent, mcp | `not-found` |
| `problems` | Build: Problems | read | agent, mcp | `not-found` |
| `clean` | Clean Project | write | agent, mcp | `not-found` |
| `list-builders` | Build: Builders | read | agent, mcp | `not-found`, `several-projects` |
| `configure-builder` | Build: Configure a Builder | write | agent, mcp | `not-found`, `several-projects`, `no-builder`, `bad-manifest` |
| `templates` | Templates of Projects | read | agent, mcp |  |
| `new-project` | New Project… | write | agent, mcp | `not-a-name`, `exists`, `no-storage`, `no-template` |
| `show` | Problems | read |  |  |

**View types**

`org.statewalker.build/problems`

**Menu items and keys**

- `run`: Build Project (`build`, key `Ctrl+Shift+B`); Rebuild Project (`rebuild`); Clean Project (`clean`)
- File: New Project… (`new-project`)
- View: Problems (`show`)
- `system.workbench/statusbar`: Problems (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build/jobs` | workspace | any |  |
| `org.statewalker.build/chain-storage` | workspace | any |  |
| `org.statewalker.build/products` | workspace | any |  |
| `org.statewalker.build/pages` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.build/notify` | `"bell"` | A build fails, or works again (choice, group `notifications`) |

**Halves**

- Server part (its fragment instance): `rpc`, `put`, `start`, `active`, `ended`.
- Client half (`../client/client.tsx`): the components `BuildProblems`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **Errors of open files.** A command with the tag `CHECKS` (`./api`), which takes `{ uri }` and answers `{ diagnostics }`, is asked about each file open in an editor, and the Problems view shows what it finds beside the builds' problems. This fragment has none itself: `org.statewalker.typescript` brings one.
- **Commands that failed.** A command the member ran that failed unexpectedly (the runtime's `FailedCommands`) is listed in the Problems view with its reason, until they take it off the list or the workspace restarts.
- **Fix with the assistant.** A command with the tag `FIXES` (`./api`), which takes `{ project }`, is offered as a button beside each build that fails in the Problems view. This fragment has none itself: `org.statewalker.developer` brings one.

- The contribution point `Builder` (`./api`): a builder fragment provides a `BuilderSpec` at the workspace level: its `id` (its fragment's, or `<id>/<name>`), `title`, the `nature` it builds (default: its id), its code's `version`, the `storage` its engines keep their state in (its own instance's), and its webrun-builder `pipeline(target)` for one project (`BuildTarget`: the project, its manifest's config for the builder, its files, its output folder). A project is built by a builder when its natures hold the builder's nature or its manifest's `builders` name it (`"<id>"` or `{ "id": "<id>", … }`, the rest its config); an entry with `"on": false` turns off a builder that a nature brings. One that judges what the others built (`last: true`, a project's tests) runs after them, not at all when one of them failed, and its run ends between two tasks once the project changes; its `BuildInfo` says `last`, so a preview takes nothing from it.
- Incremental and resumable builds on webrun-builder: one engine per (builder, project); a task runs again only when a row it read changed; its state is a FilesKV in the builder's instance, so a build after the runtime sleeps runs only what changed meanwhile. Its sources (`SOURCES`) are the project's files by path, fingerprinted by size and content hash, leaving out dot folders, `node_modules`, the output folder, collections of documents (`*.collection.json`) and `.projectignore`'s matches. A builder's code or config changing runs every task again.
- Builds follow `ProjectChanges`: every batch touching a project's files (not its output folder) builds that project again, as the runtime's own work. From the runtime's start this holds for the projects built before; for every project once the builds are in use in a wake (a command, the Problems view). What a build writes is reported to the change stream (a preview reloads) and never builds again.
- **New Project…** (File, New; `NewProject`) makes a project from a template, builds it and opens it: its name and the template are asked for when no name is given, and it goes beside the project the person has open. A fragment offers a template as a `ProjectTemplate`: `id` (its fragment's, or `<id>/<name>`), `title`, `description`, `order`, `open` (the file shown first) and `files(name)`, the files by their paths with `.project/manifest.json` among them. One that names `natures` is offered where all of them are. Its texts in other languages are its sidecar's, `template.<name>.title` and `template.<name>.description`. `ListTemplates` (`templates`) names those there are, in the language of who asks.
- The output folder is the manifest's `output`, else `build` (`outputFolder(project)`). A path the manifest names must stay inside the project (`insideProject`): a URI (another Mount), an absolute path, `..` or a dot folder (`.project/`, `.git`) is refused, the build does not start and the manifest has the problem. The output folder must be the builds' own: new or empty when a builder first builds into it, then recorded in that builder's instance, else the build is refused, so a manifest naming an existing folder (`docs`, `src`) never has it overwritten. A build overwrites or removes only what it wrote. What it is writing is recorded before the write, so an output finished right before the host stopped is still its own. Another file of that name is left as it is, its output unbuilt, and a warning at that file says so (only those who read it see it). Those outputs are kept in the builder's instance with what it wrote (the warning outlives the runtime's sleep; Clean forgets them) and are looked at again when the change stream says a file in the way went, and on every Build, so the output is built once its path is free and the warning goes. Clean removes only what builds wrote.
- Access: a source whose path rules are narrower than the output folder's (hidden from a member, a role or agents the folder is not hidden from) is left out, no builder reads it, and a warning at it says so; a rule set later takes its output away on the next build. `build` and `clean` need the caller's write access to the output folder and everything under it (a refusal names no entry). A project is named by its name or folder URI among those the caller sees: else the declared error `not-found` (`{ project }`, 422), the same for one hidden from them as for one that does not exist, its message the fragment's `error.not-found`. The inputs' limits are in their schemas (`MAX_PROJECT`, `MAX_BUILDER`): the runtime refuses what does not fit (`invalid-input`, 400) before a command runs. `status` and `problems` answer only what the caller sees; each problem carries the `uri` it is about, so the runtime's reply redaction drops what the caller may not read.
- An agent held to a part of a project (`withinFiles`: a chat on chosen documents) has none of these commands on it (`not-found`): a build reads the whole project, and its problems and its output tell of the rest.
- A builder whose sources are read as pages says which page each becomes (`BuilderSpec.pageOf(path)`: `notes/a.md` → `notes/a.html`). The workspace adapter `Pages` answers it for any file: `of(uri)` gives its project and its page in the output, built or not yet; undefined for a file no builder makes a page of, or one a build wrote.
- `Build` (`project`, `builder?`, `full?`) builds now and waits, answering each build's `BuildInfo`; `BuildStatus` answers where each build stands; `ListProblems` the problems (`ProjectProblem[]`); `CleanBuild` forgets the state and empties the output folder, so the next build is full. `ListBuilders` answers the builders there are, the steps of the chain, and, with a `project`, which build it, whether its nature or its manifest says so, and their options (to those who may read the manifest). `ConfigureBuilder` turns one on or off or replaces its options (`config`), in the project's manifest, which its caller needs to be able to write; options alone turn nothing on, and what a builder made stays until `CleanBuild`.
- Problems: a builder's tasks report them in the `PROBLEMS` collection (`reportProblems`), each at a path, line and column; a task that fails is one too. They go away when fixed.
- In the Run menu, `Build`, `RebuildProject` (all of it, from nothing kept) and `CleanBuild` act on the Project their caller works in (the file in front's) when they are given none.
- The Problems view lists the problems by file, the errors first, each opening its file at its line, then the builds with their state, Build, Rebuild and Clean. `ShowProblems` opens the caller's own (`problemsView(user)`), filled as them; when a build moves on the builds announce the typed change `BuildsChanged`, the view reloads (`on`), its `stale` moves on and its panel reads it again as its member: that is the progress. Its actions (refresh, build, clean) run as the member.
- Notifications (when the application has `system.workbench`): to each member, when a build starts failing for them and when it recovers, in the workspace's language, naming no project, with a button opening the clicker's own Problems view. Each counts the errors that member sees (as `status` does for them), and a member who sees none of the failing files is told nothing: the workbench's per-member `notify`, on their own pages alone.
- **Problems the builds do not find.** A fragment that knows of some contributes a `ProblemSource` (`problems(uri)`, asked as the runtime): `ListProblems` and the Problems view have them too, each caller those of the files they see, and `ProblemsChanged` has the open views read again. [`org.statewalker.scripts`](../org.statewalker.scripts) tells so of a data file that its script failed to make.
- Builds run as jobs: each build (one builder over one project) is the fragment's Workflow `build` (`src/workflow.ts`), declared and started by its server part (`start`), reached through the fragment's adapter `BuildJobs`: as a job of the caller's (a `Build`, `ctx.get(BuildJobs)`) or of the runtime's own (the change stream). One step per build task: its steps run in the runtime (`Fragment.steps`, `this.env.runtime`): `begin` syncs the sources, each `task` runs the engine's next task (committed alone, with its state and the outputs it wrote), `finish` reads the problems and tells the members. Each step acts as the job's starter (the runtime for a build of its own): a source hidden from them is left out with a warning, an output they may not write is refused (a problem), and a starter no longer a member stops the build at its next step. A build cut by a host restart goes on from its last task done, by itself (a step the restart cut runs again); it shows in its starter's Jobs (system.jobs: its progress, a log line per task, cancel). One job at a time per build: a submission before it synced joins it, one after waits for the next job; the server part keeps which job runs each build, so a later wake finds it again, and the runtime reads its unfinished builds when it wakes (which wakes an engine that did not resume them). Clean cancels the running build and waits for its end.
- The chain: what the platform derives from every project's files, step by step (their text, its pieces, an index of them), where a builder makes one project's output. One engine per project (and per Mount, for its files outside its projects) runs the steps of every fragment, so a step reads what the ones before it made, and a changed file runs only what depends on it. This fragment gives the first two: `EXTRACT` reads a file through its `MarkdownAdapter`, whatever its type (rows in `CONTENT`: a fingerprint, or why the file has no text), and `SPLIT` cuts its sections into pieces of at most 2,000 characters (rows in `PIECES`). A third collection, `SUMMARIES` (`SummaryRow`), holds what a file is about, where a fragment writes that, as `org.statewalker.summaries` does; without one it stays empty. A fragment adds its own with `provide(Step, { level: "workspace", create: () => spec })`: a `StepSpec`, its `id`, its `version` (a new one runs that step again, and what follows only where the result is another) and its webrun-builder `builders(target)` (none while a setting turns it off: turned on again, it runs on every file), which read the collections before them, never the files, and keep what is too large for a row in `target.storage`. Its tasks run up to 32 at a time, and a change of the project waits for them: a slow step names a smaller `batch`. A version may be a function of the project, asked when the runtime wakes and at `Products.refresh()`, which has the projects in use go on with their steps as they are now. A step that throws on a file leaves the others alone, and is tried again when the file changes or the runtime wakes. A file whose reader is `busy`, as too many are being read, is asked for again until there is room.
- Files are read apart from the batches that write what was read: four at once (one more for a file just changed), the next as soon as one ends, each start and each task giving way to what else waits for the thread, and resting as long as it was busy. So a slow file holds up no other, and one not read in three minutes is given up. What runs is written down before it starts: when the host ends under it (its memory ran out), the files being read are read again after all the others, one at a time, and one that was being read three times as the host ended is left out, with an error in `failures`, until it changes or is read again by force. While the storage of the files does not answer (its page is closed), no file fails: who asks gets what there is, and the job waits up to ten minutes for it.
- `Products` reads the chain, as its caller: `ready(project, steps?)` brings a project up to date and waits for the steps named and those they build on, not for a slower one (`again` has it look at the files, or those under a path, now, and with `force` read them again); `state` says when a project was last scanned and whether it has more files than a scan takes and whether it is being worked on; `rows`, `sections`, `pieces` and `failures` leave out the files the caller may not see. A project is read when someone first asks, by a scan (a file of the same size and time is not read again; up to 5,000 files; a file whose name says that it holds no text, such as a picture or an archive, is not opened and does not count), and then follows `ProjectChanges`, scanned again when used a minute after its last scan. The files reported changed go before the others, the last one first (at most 32: more are a copy or a checkout), through every step but the slow ones (`batch`), which take their turn: a note saved while many PDFs are read waits only for those being read at that moment. The work is the runtime's own; what is left after three seconds, or more than a hundred tasks at once, goes on as its job (the Workflow `build`), which survives a sleep or a restart. A step of that job lasts about four seconds, whatever it waits for: the work goes on, and the next step waits for it. A step the host lost for good does not end the job: the next one follows, unless five in a row are lost. Everything is kept in this fragment's instance and goes with the project.
- `./builder`, for builder fragments: `stateServer` (a builder's server part: its instance's `sqlite` storage) and `instanceStorage(f)` (`f`: its adapter's link as the runtime, `f.asRuntime()`); `lend(files, use)`, `answerLent` and `lentFiles(ask, token)`, which lend a project's files to that server part for the time of one call; `reportProblems`, `readText`, `writeBytes`, `hashOf`; `hearing(files, heard)`, a project's files that tell each path a build reads or looks for; and one build with no runtime (`openEngine`, `syncSources`, `runEngine`, `problemsOf`, `buildOnce`), as the browser host test runs it.
- The client half draws the Problems view (`BuildProblems`, with the shadcn kit) and its tab. Its texts, menus and notifications are translated by the sidecar `org.statewalker.build.l10n` (de, fr, ru); a builder's title is its own fragment's `builder.title`.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`), `@statewalker/core.sdk` (`Projects`, `Access`, `Jobs`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`; optionally `@statewalker/system.workbench` (`Workbench`) for the notifications.
- A host that runs Workflows (every host of the platform: `ctx.jobs`); `system.jobs` in the application for people to follow and cancel builds.
- `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-files-composite`, `@statewalker/webrun-files-rpc`; `@statewalker/core.sdk/access` (`AuthError`).
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import modulesRuntime from "@statewalker/fragment.build-modules";
import { server as modulesServer } from "@statewalker/fragment.build-modules/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const build = withServer(buildRuntime, buildServer);
const modules = withServer(modulesRuntime, modulesServer);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  build,
  modules,
]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/site/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "site" }));
await write("index.html", '<script type="module" src="main.js"></script>');
await write("main.ts", "const n: number = 1;\n");
await app.run(Build, { project: "site" }); // { builds: [{ builder: "org.statewalker.build-modules", state: "ok", output: "resource://notes/site/build", … }] }
await app.run(ListProblems, { project: "site" }); // { problems: [] }
```

An application includes it by listing `org.statewalker.build` in `Application.fragments`, with the builder fragments it wants. Each fragment's runtime half and server part (its `./server` entry) are built and loaded apart, and the host pairs them (`withServer`, `fragmentPackage`). A builder fragment's server part is `stateServer` (`./builder`: `export { stateServer as server } from "@statewalker/fragment.build/builder"`); its runtime half declares its own adapter to its instance, `adapter(State, (f) => ({ storage: instanceStorage(f.asRuntime()) }))` (a build is the runtime's own work), and `provide(Builder, { level: "workspace", facts, create: (workspace) => ({ ...facts, storage: workspace.require(State).storage, pipeline }) })`, its facts (`{ id, title, version }`) data a catalog reads without creating anything. A compiler belongs in the server part, beside `stateServer` (`{ ...stateServer, ...defineServer({ transform }) }`), as in `org.statewalker.build-modules`: the runtime half of every fragment shares one Worker.

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`): this fragment and a stand-in builder (`tests/stand-in.ts`: `.txt` files upper-cased, a line with "ERROR" a problem) with what they require, in the Node host, driven through the edge as alice (the owner), bob (an editor) and carol (a viewer).

- `tests/lent.test.ts`: the files lent to a builder's server part, by their token alone and for the time of the call, hundreds read at once.
- `tests/builds.test.ts`: a project built into its output folder; an edit built again by the change stream, that file alone, a removed file's output gone; problems coming and going; the manifest's output folder, a nature, clean; the state resumed after the runtime sleeps; each caller reading what they see, a viewer not building; an output folder outside the project refused, nothing written; the build's own output never building again; problems' URIs dropped by the runtime's `redact`; a source hidden from someone the output folder is not left out (also for agents, a rule set or lifted later); an output folder holding files no build wrote refused, Clean removing nothing of it; another's file in the build's folder neither overwritten nor removed, a refusal naming no entry; that output built once the file goes (by the change stream, or by Build after the runtime slept), its warning kept across a sleep and gone with Clean.
- `tests/last.test.ts`: a builder that judges the others: after them, not once one failed, its run ended by a change, what it finds told as problems.
- `tests/configure.test.ts`: the builders listed, with why they build a project and their options; one turned on and off, over a nature too; options alone; the rest of the manifest kept; who may, what is refused, and what a caller who may not read the manifest is told.
- `tests/views.test.ts`: a member's Problems view, theirs alone, filled as them, stale as builds move on; its actions as the member; the notifications, each member's own, counting the errors they see, none to a member who sees none of the failing files.
- `tests/client.test.tsx` (jsdom): the panel and the tab.
- `tests/jobs.test.ts` (with system.jobs): a build is its caller's job, in their Jobs, one step per task with its progress and log; one the change stream starts is the runtime's own; one interrupted by a host restart (the host over a data directory) resumes by itself from its last task done; Clean cancels the running build; its starter removed mid-build stops it at the next step; its starter made a viewer mid-build, its tasks write nothing more.
- `tests/chain.test.ts` (with the steps of `tests/chain-steps.ts`): files read through their adapters, cut and given to the next steps; a change running its own steps only, a removed file leaving nothing; a wait not held up by a slower step; a file just changed going before many slow ones; files refused as busy all read, in batches written as they come; files read several at once, one that hangs, fails or ends the host stopping no other; a step of the job ending in time; each caller reading what they see; files outside the projects; what a restart, a step's new version, a fragment installed meanwhile run again; names an address reads otherwise; a project renamed or deleted; who hears of a change; products written without their rows; the limit of files, pictures not counted; files read again on demand; a step turned off and on, or of another version, while the runtime is awake; long work going on as a job across a restart; the pieces.
- `tests/reading.test.ts`: how files are read: a storage that goes away and comes back, those that ended the host read last and alone, what waits to be written, work longer than a step.
- `tests/new-project.test.ts`: a project made from a template, by its name and by the dialog; the templates offered, and where it goes.
- `tests/errors.test.ts`: a project no one has is `not-found`, in the interface language (the sidecar's French); a name over the limit is `invalid-input`.
- `tests/contract.test.ts`: the api (every command's title, output and descriptions, its tokens plain data), its Workflow and runtime steps. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: the test application under `workerd serve` with its Workflows engine (`tests/hosts/workerd.ts`): built, built again on an edit, its problems read back after workerd restarts; a build interrupted by a restart of workerd resumes by itself, the outputs built before not written again.
- `tests/on-hosts/` (`node tests/on-hosts/run.ts node|workerd|cellb|bun|browser`, in the CI matrix): the test application as an application of apps/ builds, on each host through `@statewalker/devkit.app.node/hosts`: a build interrupted by a restart of that host resumes by itself.
- `tests/browser.test.ts`: `buildOnce` in a headless Chromium page (`tests/hosts/browser.ts`).

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.build-astro`](../org.statewalker.build-astro), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.build-fragment`](../org.statewalker.build-fragment), [`org.statewalker.build-modules`](../org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.build-tests`](../org.statewalker.build-tests), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.workers`](../org.statewalker.workers), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
