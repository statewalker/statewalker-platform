# @statewalker/core.kernel

The platform's model, which every fragment, runtime, host and page builds on: how a fragment is declared and checked, typed tokens and keys, the registry of contributions, the workspace of mounts, projects and resources, the application catalog and the app runtime's API. It uses no host API and no React, so it runs in any JavaScript runtime.

## Provides

- `.`: the fragment format (`defineFragment`, `defineSidecar`, `defineServer`, `command`, `provide`, `menu`, `setting`, `settingsGroup`, `messages`, `viewType`) and its checks (`checkKeys`, `checkRequires`, `providedIds`).
- `.`: a server half's `fetch` (`ServerFetch`, `ForwardedRequest`, `ForwardedResponse`), which requests to `/runtimes/<user>/<name>/fragments/<id>/<path>` reach, and its context (`ServerContext`):
  - `kv`, and `storage` (`SqlStorage`): the SQLite database of the calling fragment's own instance (its Durable Object's, on every host), never another instance's. A fragment may keep tables of its own there beside the instance's `kv` table, which it must not touch: name them apart, as indexer-sqlite's `idx_*` and `__indexer_manifest`. They survive the instance's sleep; its purge drops them.
  - `files(spec)`, `access`, and `alarm`: the instance's one alarm, which calls its server method `alarm` (`ALARM`) when it comes.
  - `emit(event)`: an event to its app runtime, which the fragment's runtime half hears through `f.on(listener)`.
  - `watch(spec, onChange)`: the host's watcher of a storage; undefined where the host has none.
  - The host bindings the fragment declares in `bindings`, each under its own name: `bindings: { loader: true }` gives `ctx.loader`, the host's Worker Loader (`WorkerLoader`, `WorkerCode`), undefined where the host has none. `bindingsOf(fragment, host, appRuntime)` is what a host's cell adds to the context, so a binding reaches only the fragments that declare it.
  - Workflows (statewalker/statewalker-root#879): `bindings: { workflows: [{ name, class }] }`, each class a `WorkflowEntrypoint` (the platform's base class with Cloudflare's shape: `run(event, step)`, `step.do`, `step.sleep`, `step.waitForEvent`; `this.env` a `WorkflowEnv`, its app runtime and its fragment's own server methods), gives `ctx.workflows.<name>`, Cloudflare's Workflow API (`create`, `createBatch`, `get`, and each instance's `status`, `pause`, `resume`, `terminate`, `restart`, `sendEvent`). A host runs one Workflow per (fragment, name) (`workflowsOf(catalog)`, `workflowNameOf`, `workflowBindingOf`); `ctx.workflows` scopes its instance ids to the calling app runtime (`scopedWorkflow`, `workflowScopeOf`), so no fragment reaches another fragment's instances or another runtime's, and seals the params with whose instance it is, which the host's entrypoint opens (`openWorkflowEvent`).
  - Jobs (statewalker/statewalker-root#880, `jobs.ts`): `ctx.jobs.start(name, { title, params })` starts a declared Workflow as a job of the call's principal (and agent), recorded in the app runtime's index; its run acts as that starter (the call's user and agent are sealed with its params, `WorkflowCaller`, and its `env.server` calls carry them: the instance checks their access as the runtime knows them when the run calls, their teams the latest their tokens named); its run gets `this.env.job` (`progress`, `log`, the cancel's `signal`, `waitOn(kind, wait)`: the job waits on a person while `wait` runs, `JobInfo.waitsOn` (`request`, `ask-user`, `approval`; statewalker/statewalker-root#922), which a `JobSource` sets on its own jobs too; `JobCancelled` where a cancelled run's next step would start), and `this.env.runtime(name, ...args)`: the fragment's runtime step `name` (`Fragment.steps`, statewalker/statewalker-root#882), run in its app runtime on the workspace assembled now, told the job it serves (`StepScope.job`), for long work that needs the runtime half (the build fragment's builds); the runtime refuses a step of a job it does not hold, of another fragment, or that has ended. A step acts as the job's starter, as `env.server` does: `scope.caller` is a handle of theirs for that step alone, so `Access`, `Projects`, a project's guarded files and `f.for(caller)` act with their access (their agent's rules for an agent's job, their teams the latest the runtime knows); a starter no longer a member is refused before the step runs; a command run for that handle is refused (it is no token). A job of the runtime's own has no caller. The runtime provides `Jobs` (`runtime/jobs`): `list`, `get` (the log after a stamp, the result), `cancel` and `onChange`, each as the caller (`JobInfo`, `JobDetail`, `JobEvent`). A fragment whose jobs are its own, not its Workflows (an FSM process run, statewalker/statewalker-root#885), lists them in the same views through `Jobs.provide(source)` from its runtime half's `start`: a `JobSource` (`list`, `get`, `cancel`, `onChange`, each as the caller) whose jobs the index names `<fragment>:<id>` (`sourceJobId`) and lets the caller see and cancel by its own rules on the starter and agent the source answers. A fragment provides only its own jobs (`source.fragment` its own id) and only from its `start`: the runtime refuses any other provide, so no fragment answers for another's jobs; a source's answer for an id other than the one asked is taken as none.
  - `Fragment.start(scope, f)`: the runtime half's own start. The app runtime calls it once it has assembled its workspace: on the first call of each wake (a call, an alarm, an instance's event, a job's report), and again each time the workspace is replaced (a fragment installed, removed or upgraded), the old workspace's stops running first. It runs in the runtime cell, the same on every host, as the runtime's own work (`scope.caller` is undefined), once per assembled workspace. It may subscribe to what the runtime or other fragments provide (an adapter's `onChange`, `f.on`) and return the function that stops it; it must not start long work or wait on a caller, and a start that throws is logged and skipped. A command or a provided adapter runs only when someone calls it; `start` is for what must be heard before anyone does: system.jobs hears every job's end to notify its starter.
  - A job step that needs the runtime's workspace (a project's files through `ProjectFiles`, the mounts, another fragment's commands) reaches it through the runtime half, by default directly: `this.env.runtime(name, ...args)` runs the fragment's `steps[name]` there and answers its result (above), as the build fragment's builds do, one step per task (`fragments/org.statewalker.build`, `workflow.ts`, `builds.ts`); a step a restart cut is an attempt that did not finish, so give such a step retries and keep it safe to run again (on CellB it resumes only once its engine is reached: statewalker-platform#456). New code uses this path. The existing alternative, for a job of the runtime's own only and not for new code, is events, as the wiki's background re-index does (to move onto `env.runtime`: statewalker-platform#457) (`fragments/org.statewalker.wiki`, `workflow.ts`, `background.ts`, `server.ts`): the run's `env.server` reaches the fragment's instance only, and the instance's `emit` reaches the runtime half:

    ```ts
    // workflow.ts: one step asks, then waits for the answer as an event
    await step.do(`ask ${n}`, async () => (await this.env.server("request", event.instanceId, n, input), null));
    const { payload } = await step.waitForEvent(`wait ${n}`, { type: `done-${n}`, timeout: "10 minutes" });
    // server.ts: the instance passes the request on, and the answer back to the job
    request: ({ emit }, job, n, input) => emit({ type: "request", job, n, input }),
    answer: async ({ workflows }, job, n, result) =>
      (await workflows!.flow.get(job)).sendEvent({ type: `done-${n}`, payload: result }),
    // start(scope, f): the runtime half does the work in the runtime cell and answers
    f.on((e) => { if (isRequest(e)) void work(scope, e.input).then((r) => f.server.answer(e.job, e.n, r)); });
    ```

    The engine keeps an event sent before the step waits for it (on every host). The work runs as the runtime, so a member never gets its result directly: filter by the caller where it is read (`access.check`), or answer only what the job's starter may see. An answer that never comes (the runtime restarted during the work) ends the wait at its timeout.
- `.`: typed tokens (`commandToken`, `adapterToken`, `viewToken`; a command token's `http: { method, path }` is the route it answers at, `HttpRoute`) and keys (`splitKey`, `ownsKey`, `toolName`, `commandOfTool`, `isHttpPath`, `matchHttpPath`).
- `.`: the `Registry` of contributions; `Registry.fragments()` lists the fragments contributed, those that contribute nothing too.
- `.`: the `Workspace` with its `Mount` (where a storage attaches: `MountDeclaration`, `mount://<name>`), its `Project` (a folder with `.project/manifest.json`, or a declared one: `project://<name>`, kept by `setProjects` from what the files fragment finds; `ProjectManifest`, `DeclaredProject`, `ProjectData`, the `Projects` adapter), `Resource` (its `mount`, its `project`) and `ResourceView`; URIs (`parseUri`, `parentUri`, `childUri`, `mimeOfName`), JSON Schema `validate`, `toBase64` / `fromBase64`.
- `.`: the catalog (`newCatalog`, `applicationOf`, `compareVersions`), an application's brand (`Application.branding`, a `Branding`: `title`, `accent`, and optionally `logo`, `favicon`, `tokens: { light, dark }`, `fonts` and `runtimeBadge`, which its page applies; statewalker/statewalker-root#915, #917), an application's rewording of the chrome's texts (`Application.messages`, as bundles ranked above every sidecar: `applicationBundles`; the protected texts it may not reword, the vault's, consent, access, grants and permissions: `isProtectedKey`; statewalker/statewalker-root#916) and an application's hosting needs (`Application.hosting`: `crossOriginIsolated`). `hostingOf(catalog)` is the union a host serves; `hostingHeaders(hosting, "page" | "frame")` gives the headers: COOP and COEP on the page, COEP and CORP on a frame it embeds.
- `.`: the app runtime's API tokens: `Settings`, `Vault`, `Content`, `Views` (its `members()`: the members the view hub serves now, each with `sees(uri)` under every token their connections hold, which stay in the runtime; for what a fragment sends one member alone), `PageFiles`, `Peers` (which a fragment provides: the peers that may reach the runtime) and `Access`. `Access.run` runs a command in process for a caller (through `withCaller`) past the same checks as the runtime's entry; `Access.covers(from, to)` says whether whoever may read under `to` may read `from` too. `RuntimeApi.proposeInstall(ids, { reason })` asks the owner to install fragments the runtime lacks (`InstallProposal`); it installs nothing.
- `.`: `RuntimeApi.member(user)` gives a member's principal as the runtime knows them now, without a call of theirs (a view of theirs loading): their level from the owner and the access list, with a team's grant counted for the teams their latest token named. `Access.ofMember(user)` gives their path rules.
- `.`: a client's attach to an app runtime: `attachWorkspace(snapshot, link, halves)`, `snapshotOf` (the runtime's side), `proxyCommand`, `isRuntimeEvent`.
- `./views`: the view object types `View`, `ViewType`, `ActionContext`, `ViewRef`. It is its own entry because its `View` (a view object) is not the main entry's `View` (an adapter that opens).
- `./a2ui`: how a fragment describes its views. The A2UI messages its surfaces are built with (`text`, `row`, `column`, `divider`, `list`, `field`, `button`, `image`, `act`, `bind`) over webrun-views' `ui`, their types (`Component`, `Binding`, `Bound`, `A2uiMessage`, `ActionMessage`), and the shared views: `Editor` (the view every editing fragment provides), `editorRef`, `editorHead`, `watchesOwn`. It renders nothing.
- `./client`: the contract of a fragment's client half: `ClientModule`, `ClientRenderer` (components, surfaces, page items), `ClientContext` and `InstanceContext` (what the page gives it: `run`, resources' bytes, and `narrow`, a `NarrowedLink` under the page's token narrowed by a Biscuit block), `ClientElement`, `SurfaceInfo`, `PageItem`, `PageTranslate`, and `draftText` (a text bound to a view object's draft field).

For one release the old names still read: `ProjectDeclaration` (a `MountDeclaration`), a Workspace's `projects` option (its mounts), `project://<mount>` with no project of that name (the mount), and `RuntimeApi.addProject` / `updateProject` / `removeProject` (the mount methods).

## Requires

- `@statewalker/webrun-files`: the `FilesApi` type behind a mount's storage.
- `@statewalker/webrun-views`: the declarative view types `./views` builds on, and the `ui` builders behind `./a2ui`.
- Any JavaScript runtime: no host API.

## Use

```ts
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";

const ID = "org.example.hello";
export const Greet = commandToken<{ name: string }, { message: string }>(`${ID}/greet`, {
  expose: ["agent", "mcp"],
});

export default defineFragment({
  id: ID,
  version: "1.0.0",
  contributes: () => [command(Greet, async (_scope, { name }) => ({ message: `Hello, ${name}` }))],
});
```

A fragment declares its tokens in its `api.ts` and its contributions with `defineFragment`; its `views.ts` returns components built with `./a2ui`, and its client half exports `activate(renderer: ClientRenderer)` (`./client`). A client attaches with `attachWorkspace`: its own `Workspace` from the runtime's `AttachSnapshot`, the same tokens, adapters from the fragments' client halves (local, or over the runtime's commands with `proxyCommand`), and `apply(event)` for each `RuntimeEvent` the runtime pushes.

## Test

Node only, `pnpm test`:

- `tests/model.test.ts`: adapter lookup (priority, MIME type or name ending, walking up resource, project, workspace), memo, URI forms.
- `tests/projects.test.ts`: `mount://` and `project://`, projects kept with unique names, a resource's project, and the old names that still read.
- `tests/resource-views.test.ts`: view providers, chains, caching.
- `tests/registry-fragments.test.ts`: `Registry.fragments()`, until a source is removed.
- `tests/http-commands.test.ts`: a command's declared HTTP route, its checks, and routes that clash.
- `tests/client.test.ts`: snapshots and attach.
- `tests/keys.test.ts`, `tests/mime.test.ts`: keys and MIME types by name.
- `tests/hosting.test.ts`: hosting needs and their headers.
- `tests/a2ui-entries.test.ts`: what `./a2ui` and `./client` offer.
- `tests/boundaries.test.ts`: it imports only its declared dependencies.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Model**, layer 1 of 8: the fragment format, tokens, the registry, the workspace and rights; no host, no UI.

- Builds on: nothing.
- Used by: [`core.app-runtime`](../core.app-runtime), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.page.browser`](../core.page.browser), [`devkit.app-shell.node`](../devkit.app-shell.node), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.build-astro`](../../fragments/org.statewalker.build-astro), [`org.statewalker.build-bundle`](../../fragments/org.statewalker.build-bundle), [`org.statewalker.build-modules`](../../fragments/org.statewalker.build-modules), [`org.statewalker.build-notebooks`](../../fragments/org.statewalker.build-notebooks), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.hello`](../../fragments/org.statewalker.hello), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.notes-export`](../../fragments/org.statewalker.notes-export), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
