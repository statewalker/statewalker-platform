# @statewalker/fragment.build

Builds Projects as their files change: builder fragments (a server bundle, client modules, an Astro site, notebooks) contribute to it, and it runs them incrementally into the project's output folder and shows their problems in a Problems view. People, agents and MCP can build, clean and read the status and problems through its commands.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.build/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `build` | Build: Build a Project | write | agent, mcp |
| `status` | Build: Status | read | agent, mcp |
| `problems` | Build: Problems | read | agent, mcp |
| `clean` | Build: Clean | write | agent, mcp |
| `show` | Problems | read |  |

**View types**

`org.statewalker.build/problems`

**Menu items and keys**

- View: Problems (`show`)
- `system.workbench/statusbar`: Problems (`show`)

**Halves**

- Client half (`../client/client.tsx`): the components `BuildProblems`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- The contribution point `Builder` (`./api`): a builder fragment provides a `BuilderSpec` at the workspace level: its `id` (its fragment's, or `<id>/<name>`), `title`, the `nature` it builds (default: its id), its code's `version`, the `storage` its engines keep their state in (its own instance's), and its webrun-builder `pipeline(target)` for one project (`BuildTarget`: the project, its manifest's config for the builder, its files, its output folder). A project is built by a builder when its natures hold the builder's nature or its manifest's `builders` name it (`"<id>"` or `{ "id": "<id>", … }`, the rest its config).
- Incremental and resumable builds on webrun-builder: one engine per (builder, project); a task runs again only when a row it read changed; its state is a FilesKV in the builder's instance, so a build after the runtime sleeps runs only what changed meanwhile. Its sources (`SOURCES`) are the project's files by path, fingerprinted by size and content hash, leaving out dot folders, `node_modules`, the output folder and `.projectignore`'s matches. A builder's code or config changing runs every task again.
- Builds follow `ProjectChanges`: once the builds are in use in a wake (a command, the Problems view), every batch touching a project's files (not its output folder) builds that project again, as the runtime's own work. What a build writes is reported to the change stream (a preview reloads) and never builds again.
- The output folder is the manifest's `output`, else `build` (`outputFolder(project)`). A path the manifest names must stay inside the project (`insideProject`): a URI (another Mount), an absolute path, `..` or a dot folder (`.project/`, `.git`) is refused, the build does not start and the manifest has the problem. The output folder must be the builds' own: new or empty when a builder first builds into it, then recorded in that builder's instance, else the build is refused, so a manifest naming an existing folder (`docs`, `src`) never has it overwritten. A build overwrites or removes only what it wrote. Another file of that name is left as it is, its output unbuilt, and a warning at that file says so (only those who read it see it). Those outputs are kept in the builder's instance with what it wrote (the warning outlives the runtime's sleep; Clean forgets them) and are looked at again when the change stream says a file in the way went, and on every Build, so the output is built once its path is free and the warning goes. Clean removes only what builds wrote.
- Access: a source whose path rules are narrower than the output folder's (hidden from a member, a role or agents the folder is not hidden from) is left out, no builder reads it, and a warning at it says so; a rule set later takes its output away on the next build. `build` and `clean` need the caller's write access to the output folder and everything under it (a refusal names no entry). A project is named by its name or folder URI among those the caller sees (404 else). `status` and `problems` answer only what the caller sees; each problem carries the `uri` it is about, so the runtime's reply redaction drops what the caller may not read.
- `Build` (`project`, `builder?`, `full?`) builds now and waits, answering each build's `BuildInfo`; `BuildStatus` answers where each build stands; `ListProblems` the problems (`ProjectProblem[]`); `CleanBuild` forgets the state and empties the output folder, so the next build is full.
- Problems: a builder's tasks report them in the `PROBLEMS` collection (`reportProblems`), each at a path, line and column; a task that fails is one too. They go away when fixed.
- The Problems view: `ShowProblems` opens the caller's own (`problemsView(user)`), filled as them; when a build moves on it is marked `stale` and its panel reads it again as its member: that is the progress. Its actions (refresh, build, clean) run as the member.
- Notifications (when the application has `system.workbench`): to each member, when a build starts failing for them and when it recovers, in the workspace's language, naming no project, with a button opening the clicker's own Problems view. Each counts the errors that member sees (as `status` does for them), and a member who sees none of the failing files is told nothing: the workbench's per-member `notify`, on their own pages alone.
- The run loop behind one seam (`src/runner.ts`, `localRunner`): one run at a time per (builder, project), the next waiting and later submissions joining it.
- `./builder`, for builder fragments: `stateServer` (a builder's server half: its instance's `sqlite` storage) and `instanceStorage(f)`, `reportProblems`, `readText`, `writeBytes`, `hashOf`; and one build with no runtime (`openEngine`, `syncSources`, `runEngine`, `problemsOf`, `buildOnce`), as the browser host test runs it.
- The client half draws the Problems view (`BuildProblems`, with the shadcn kit) and its tab. Its texts, menus and notifications are translated by the sidecar `org.statewalker.build.l10n` (de, fr, ru); a builder's title is its own fragment's `builder.title`.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`), `@statewalker/core.kernel` (`Projects`, `Access`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`; optionally `@statewalker/system.workbench` (`Workbench`) for the notifications.
- `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-files-composite`, `@statewalker/webrun-files-rpc`; `@statewalker/core.access` (`AuthError`).
- For the client half: `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn`, React.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import build from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import modules from "@statewalker/fragment.build-modules";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, files, build, modules]);
const write = (path: string, text: string) => app.run(WriteFile, { uri: `resource://notes/site/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "site" }));
await write("index.html", '<script type="module" src="main.js"></script>');
await write("main.ts", "const n: number = 1;\n");
await app.run(Build, { project: "site" }); // { builds: [{ builder: "org.statewalker.build-modules", state: "ok", output: "resource://notes/site/build", … }] }
await app.run(ListProblems, { project: "site" }); // { problems: [] }
```

An application includes it by listing `org.statewalker.build` in `Application.fragments`, with the builder fragments it wants. A builder fragment declares `server: stateServer` and `provide(Builder, { level: "workspace", create: () => ({ id, title, storage: instanceStorage(f), pipeline }) })`.

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`): this fragment and a stand-in builder (`tests/stand-in.ts`: `.txt` files upper-cased, a line with "ERROR" a problem) with what they require, in the Node host, driven through the edge as alice (the owner), bob (an editor) and carol (a viewer).

- `tests/builds.test.ts`: a project built into its output folder; an edit built again by the change stream, that file alone, a removed file's output gone; problems coming and going; the manifest's output folder, a nature, clean; the state resumed after the runtime sleeps; each caller reading what they see, a viewer not building; an output folder outside the project refused, nothing written; the build's own output never building again; problems' URIs dropped by the runtime's `redact`; a source hidden from someone the output folder is not left out (also for agents, a rule set or lifted later); an output folder holding files no build wrote refused, Clean removing nothing of it; another's file in the build's folder neither overwritten nor removed, a refusal naming no entry; that output built once the file goes (by the change stream, or by Build after the runtime slept), its warning kept across a sleep and gone with Clean.
- `tests/views.test.ts`: a member's Problems view, theirs alone, filled as them, stale as builds move on; its actions as the member; the notifications, each member's own, counting the errors they see, none to a member who sees none of the failing files.
- `tests/client.test.tsx` (jsdom): the panel and the tab.
- `tests/contract.test.ts`: the api and the runner. `tests/l10n.test.ts`: the sidecar.
- `tests/workerd.test.ts`: the test application under `workerd serve` (`tests/hosts/workerd.ts`): built, built again on an edit, its problems read back after workerd restarts.
- `tests/browser.test.ts`: `buildOnce` in a headless Chromium page (`tests/hosts/browser.ts`).

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.access`](../../packages/core.access), [`core.kernel`](../../packages/core.kernel), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench), [`ui.view.shadcn`](../../packages-react/ui.view.shadcn).
- Used by: [`org.statewalker.build-astro`](../org.statewalker.build-astro), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.build-modules`](../org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../org.statewalker.build-notebooks), [`org.statewalker.preview`](../org.statewalker.preview), [`apps/code-studio`](../../apps/code-studio).
<!-- layer:end -->
