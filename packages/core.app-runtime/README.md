# @statewalker/core.app-runtime

The app runtime that every host runs: the runtime, fragment-instance and profile cells (Durable Objects on every host), the RPC each kind of cell answers, and the runtime's view hub on `@statewalker/webrun-views`. A host constructs the cells and gives them storage; this package holds no host code.

## Provides

- `.`: the cells `RuntimeCell`, `FragmentCell`, `ProfileCell` and their `Env` (`CellNamespace`, `CellStub`). A fragment instance's `alarm()` is its host's alarm, set through `ctx.alarm` (`AlarmPort`).
- Keyed fragment instances (statewalker/statewalker-root#954): one `FragmentCell` class serves a fragment's main instance and its keyed ones (`<app runtime>/<fragment id>:<key>`, core.kernel `instanceName`), the key the last argument of `invoke`; a host gives the cell its namespace of fragment instances (`FragmentCell`'s last constructor argument) for `ctx.instances`. A keyed instance registers in its main one before its first call runs (`instanceAdd`); the main one lists them (`instanceKeys`), deletes one (`instanceDelete`: its purge, then its key) and, on its own purge, purges every registered key first. `exportRuntime({ data: true })` adds each keyed instance's `export` under `<fragment id>:<key>`, after its main one's, and `importRuntime` gives them back to the same keys. A keyed instance's alarm runs `alarm` with its key. Tested in core.host.node's `tests/keyed-instances.test.ts` (CellB) and core.host.workerd's (workerd).
- The runtime's public methods include, besides the JSON API, `httpCommand` and `httpRoute` (a command over HTTP), `forward` (a request to a server half's `fetch`) and `openapi` (its OpenAPI document, filtered by the authorizer to what the caller may call), all reached through `entry`. Its internal `instanceEvent` delivers a fragment instance's `ctx.emit` to the fragment's listeners (`f.on`); its `proposeInstall` records the fragments proposed to the owner (`describe().proposals`) until `install` or a `block` consent clears them.
- The runtime's `tool(name, args, caller, input?)` (MCP's `tools/call`, statewalker/statewalker-root#921, `tool-input.ts`): the arguments are checked, the workspace's `AgentGate` passes the call, then the command runs; it answers `{ result }`. With `input` (a caller that answers questions in band), the call runs with `CommandScope.ask`: a question with no answer yet ends the run, answering `{ asks, state }`; called again with `{ answers, state }`, the run starts over and the answered questions get their answers. The state carries the answers so far; it is sealed (HMAC-SHA-256, under a key the runtime keeps), bound to the caller's user and agent, the tool and a digest of its arguments, lives ten minutes, is used once (a random nonce, recorded as spent when a round opens it: one approval runs its write once), and admits answers only to the questions it asked; a state that fails any of these, or is used again, is a 400. Tested in core.host.node's `tests/tool-input.test.ts`.
- `.`: the RPC: `dispatch`, `METHODS`, `isKind`, `isPublic`, `runtimePrefix` and `runtimeRoute` (a runtime's one prefix, `/runtimes/<user>/<name>/`), `apiPath`, `contentPath`, `connectionPath`, `connectionOf` (`<prefix>/ws/<kind>`, or the old `/ws/<kind>/<runtime>`).
- `.`: the view hub `RuntimeViews`; the registry of files backends, which open a Mount's storage (`registerFilesBackend`, `filesBackends`, `openFiles`; the built-in `sqlite` backend keeps files in the cell's own database), and of their watchers (`registerFilesWatcher`, `filesWatchers`, `watchFiles`: what a fragment instance's `ctx.watch` uses); `PageFilesHub` (storages only the page holds), `sqlKv`, `dropTables`.
- `./page`: the page's end of its storage connection, without the cells: `servePageFiles`, `socketPort`, `runtimePrefix`, `apiPath`, `contentPath`, `connectionPath`, `VaultResponder`.
- `.`: fragments' Workflows (statewalker/statewalker-root#879): `fragmentWorkflowClasses(catalog, Base, fragmentsOf)`, the entrypoint classes a host's Worker exports, one per Workflow of the catalog by its name (`workflowClassOf`), each extending the host's `Base` (`cloudflare:workers`' WorkflowEntrypoint, or none); a run (`runFragmentWorkflow`) opens the event's envelope (whose instance it is, checked against the class's own Workflow) and runs the class its fragment declares, with a `WorkflowEnv` (its app runtime, and its fragment's own server methods on that runtime's instance). `workflowBindings(catalog, env)`: the catalog's Workflow bindings a Worker's env holds, for its fragment cells.
- The jobs (statewalker/statewalker-root#880, `jobs.ts`): the runtime cell's job index (`_jobs`) behind the `Jobs` adapter (starter and admins see and cancel; an agent sees its user's jobs and cancels only its own); a fragment instance keeps each job's own record (who started it, its title, its Workflow, where it stands), progress, stamped log lines and result (`_job`, `_job_log`) and starts its jobs (`ctx.jobs`); the index takes a job's start and reports as a nudge naming the job and reads it back from that instance, refusing a fragment the runtime does not run or an id its instance never started; a run started as a job goes through `jobRun`: `env.job`, a recorded cancel polled while a step runs (its abort signal), no step started once cancelled, a wait on a person (`job.waitOn`) kept by the instance and the index (`waits_on`, added to a table made before it) until the wait returns or the job ends (kept while the engine rests the run until the answer), how it ended told to the index. Tested in `tests/job-waits.test.ts`. A waiting job cancelled is terminated at once. A job's run reaches its fragment's runtime steps (`env.runtime`, `Fragment.steps`, statewalker/statewalker-root#882) through its instance (`jobStep`, refused for a job it never started) and the runtime cell (`jobStep`: the index's job, of that fragment, not ended), run as the job's starter: a caller handle held in memory for that step (`#stepCallers`, resolved as a member on every use, failing closed), none for a job of the runtime's own.
- A fragment's own jobs (statewalker/statewalker-root#885, `JobSources` in `jobs.ts`): a fragment whose jobs are not its Workflows (an FSM process run) provides them from its runtime half's `start` (`Jobs.provide(source)`, removed with the workspace that ran it). The `Jobs` adapter lists them beside the index's, newest first, each named `<fragment>:<id>`; reads and cancels one through its source, as the caller, after the same rules as the index's on the starter and agent the source answers (a 404 for a job the caller does not see, a 403 for one they may not cancel; an ended one stays as it ended); its listeners hear the sources' changes too. A fragment provides only its own jobs, during its own `start` (the runtime knows which fragment starts; any other provide is refused), and a source's answer for another id than the one asked is taken as none. A source that fails to list is logged and left out. Tested in `tests/job-sources.test.ts`, and through the Jobs commands in system.jobs' `tests/sources.test.ts`.
- `./testing`: `flowsFragment(id)` and `flowsTokens(id)`, a test fragment with a Workflow (a step, a sleep, a step, an event, each step counted in the instance) and the commands that drive it through `ctx.workflows`, for the hosts' Workflows tests.
- `./testing`: `Subscriber`, a test client of the view hub.

## Requires

- `@statewalker/core.kernel` (the model, `./a2ui` surfaces) and `@statewalker/core.access` (the authorizer).
- `@statewalker/db-sqlite-do` (Durable Object SQL storage), `@statewalker/webrun-files`, `webrun-files-rpc` and `webrun-files-sqlite` (mounts' files), `@statewalker/webrun-views` (the view hub).
- A host that gives each cell a Durable Object storage: `@statewalker/core.host.node`, `@statewalker/core.host.workerd`, `@statewalker/core.host.browser`, or CellB.

## Use

```ts
import { registerFilesBackend, runtimePrefix } from "@statewalker/core.app-runtime";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

// a Mount declared as { backend: "node", root: "/abs/dir" } opens this
registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});

runtimePrefix("alice/files"); // "/runtimes/alice/files"
```

This is how `@statewalker/core.host.node` adds its backend. A host constructs the cells and answers their calls with `dispatch`; the page imports `@statewalker/core.app-runtime/page` for its storage connection.

## Test

Node only, `pnpm test`:

- `tests/views.test.ts`: the view hub. One object is one surface on every connection; a write from one connection reaches the others; the app's values are read-only to subscribers; reconnects resume known surfaces; snapshot and restore; waking does not overwrite a newer write; a member's view reaches only that member's connections, and an action from a client id with mixed tokens is refused; a connection's own view (a connection view, statewalker/statewalker-root#909) reaches only that connection and goes when the last connection under its client id ends.
- `tests/connection.test.ts`: a runtime's prefix, its connection paths and the page's paths.
- `tests/entries.test.ts`: the test client is only in `./testing`, and the main entry does not re-export the kernel's tool names.

The cells run end to end in every application's tests (apps/files' and apps/notes' most).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Runtime**, layer 2 of 8: the app runtime's cells (Durable Objects), their RPC and the view hub.

- Builds on: [`core.access`](../core.access), [`core.kernel`](../core.kernel).
- Used by: [`core.edge`](../core.edge), [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.page.browser`](../core.page.browser), [`devkit.app-shell.node`](../devkit.app-shell.node), [`system.s3`](../../fragments/system.s3), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/template`](../../apps/template).
<!-- layer:end -->
