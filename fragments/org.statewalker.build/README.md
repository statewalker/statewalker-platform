# @statewalker/fragment.build

The fragment `org.statewalker.build`: the build system builder fragments contribute to (statewalker/statewalker-root#859, the projects ADR's decision 11). Builders are fragments, one per build kind (a server bundle, client modules; Astro and notebooks next); this fragment runs them.

## Provides

- The contribution point `Builder` (`./api`): a builder fragment provides a `BuilderSpec` at the workspace level: its `id` (its fragment's, or `<id>/<name>`), `title`, the `nature` it builds (default: its id), its code's `version`, the `storage` its engines keep their state in (its own instance's), and its webrun-builder `pipeline(target)` for one project (`BuildTarget`: the project, its manifest's config for the builder, its files, its output folder). A project is built by a builder when its natures hold the builder's nature or its manifest's `builders` name it (`"<id>"` or `{ "id": "<id>", … }`, the rest its config).
- Builds on webrun-builder: one engine per (builder, project), incremental (a task runs again only when a row it read changed) and resumable (its state a FilesKV in the builder's instance, so a build after the runtime sleeps runs only what changed meanwhile). Its sources (`SOURCES`) are the project's files by path, fingerprinted by size and content hash, dot folders, `node_modules`, the output folder and `.projectignore`'s matches left out: synced in full on an engine's first run in a wake, then only for the paths the change stream names. A builder's code or config changing runs every task again.
- Triggered by the change stream (`ProjectChanges`): once the builds are in use in a wake (a command, the Problems view), every batch touching a project's files (not its output folder) builds that project again, as the runtime's own work. Output goes to the manifest's output folder (`outputFolder(project)`: its `output`, never outside the project, else `build`), and what a build writes is reported to the change stream (a preview reloads).
- The run loop behind one seam (`src/runner.ts`, `localRunner`): one run at a time per (builder, project), the next waiting and later submissions joining it. When long-running jobs management returns, a runner over the jobs replaces it; nothing else starts a run.
- Problems: a builder's tasks report them in the `PROBLEMS` collection (`reportProblems`), each at a path, line and column; a task that fails is one too. They go away when fixed.
- Commands, `org.statewalker.build/<local>`, for people, agents and MCP: `build` (`project`, `builder?`, `full?`: builds now and waits), `status` (where each build stands: `BuildInfo`), `problems` (`ProjectProblem[]`), `clean` (forgets the state, empties the output folder). A project is named by its name or folder URI among those the caller sees (404 else); `build` and `clean` need write access to its folder; `status` and `problems` answer only what the caller sees, a problem of a file hidden from them left out.
- The Problems view: `show` opens the caller's (`problemsView(user)`, with `params.user`, type `org.statewalker.build/problems`), filled as them through the commands; when a build moves on (a batch done, a build ended) it is marked `stale` and its panel reads it again as its member: that is the progress. Its actions (`refresh`, `build`, `clean`) run as the member. Menus: View › Problems, and the status bar's Problems.
- Notifications: a build that starts failing, and one that recovers, in the workspace's language, naming no project (every connection shows it), with a button opening the clicker's own Problems view.
- `./builder`, for builder fragments: `stateServer` (a builder's server half: its instance's `sqlite` storage as webrun-files-rpc) and `instanceStorage(f)`, `reportProblems`, `readText`, `writeBytes`, `hashOf`; and one build with no runtime (`openEngine`, `syncSources`, `runEngine`, `problemsOf`, `buildOnce`), as the browser host test runs it.
- A client half (`client/client.tsx`): the component `BuildProblems`, drawn with the shadcn kit (Card, Table, Badge, Button, ScrollArea, Alert), and the Problems views' tab. Its texts are the view's `labels` (`src/texts.ts`), translated by the sidecar `org.statewalker.build.l10n` (de, fr, ru), as are its menus and notifications; a builder's title is its own fragment's `builder.title`.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`), `@statewalker/core.kernel` (`Projects`, `Access`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`: the tokens in its `requires`; optionally `@statewalker/system.workbench` (`Workbench`) for the notifications.
- `@statewalker/webrun-builder`, `@statewalker/webrun-files`, `@statewalker/webrun-files-composite`, `@statewalker/webrun-files-rpc`; `@statewalker/core.access` (`AuthError`).
- For the client half: `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn`, React.

## Use

An application lists it with its builder fragments (`org.statewalker.build-bundle`, `org.statewalker.build-modules`). A project asks for builders in its `.project/manifest.json`:

```json
{ "name": "site", "builders": [{ "id": "org.statewalker.build-bundle", "entry": "src/worker.ts" }], "output": "dist" }
```

A builder fragment: `server: stateServer`, and `provide(Builder, { level: "workspace", create: () => ({ id, title, storage: instanceStorage(f), pipeline }) })`.

## Test

`tests/app.ts` is the fragment's test application (its catalog host-free in `tests/app-catalog.ts`): this fragment and a stand-in builder (`tests/stand-in.ts`: `.txt` files upper-cased, a line with "ERROR" a problem) with what they require, in the Node host, driven through the runtime's command API as alice (the owner), bob (an editor) and carol (a viewer). `tests/builds.test.ts`: a project built into its output folder; an edit built again by the change stream, that file alone, a removed file's output gone; problems coming and going; the manifest's output folder, a nature, clean; the state resumed after the runtime sleeps; each caller reading what they see, a viewer not building. `tests/views.test.ts`: a member's Problems view, theirs alone, filled as them, stale as builds move on; its actions as the member; the notifications. `tests/client.test.tsx` (jsdom): the panel and the tab. `tests/contract.test.ts`: the api and the runner. `tests/l10n.test.ts`: the sidecar. Hosts: `tests/workerd.test.ts` runs the test application under `workerd serve` (`tests/hosts/workerd.ts`): built, built again on an edit, its problems read back after workerd restarts; `tests/browser.test.ts` runs `buildOnce` in a headless Chromium page (`tests/hosts/browser.ts`). `pnpm test`.
