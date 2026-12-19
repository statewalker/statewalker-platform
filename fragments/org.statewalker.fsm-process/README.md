# @statewalker/fragment.fsm-process

Runs state-machine processes in an application: people and agents start a process from a library, answer or decline the requests its runs wait on (each one a view of its own, announced to the person it is addressed to), follow and cancel runs, and an owner debugs them step by step. It hosts statewalker-fsm's engine (`@statewalker/fsm.process`) in the fragment's instance, grants the engine's acts by the caller's level on the runtime, and runs its agent states on the application's model provider or on their scripted stand-ins.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.fsm-process/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `show-processes` | Processes | read |  |
| `show-runs` | Runs | read |  |
| `open-run` | Open Run | read |  |
| `open-request` | Open Request | read |  |
| `show-debugger` | Debugger | admin |  |
| `open-debugger` | Open Debugger | admin |  |
| `processes` | List Processes | read | agent |
| `runs` | List Runs | read | agent |
| `import-run` | Import Run | admin |  |
| `download-files` | Download Files | read | agent |
| `start` | Start Run | write | agent |
| `answer` | Answer Request | write | agent |
| `decline` | Decline Request | write | agent |
| `terminate` | Terminate Run | admin | agent |
| `cancel` | Cancel Run | write | agent |

**View types**

`org.statewalker.fsm-process/library`, `org.statewalker.fsm-process/start`, `org.statewalker.fsm-process/runs`, `org.statewalker.fsm-process/run`, `org.statewalker.fsm-process/request`, `org.statewalker.fsm-process/debug-targets`, `org.statewalker.fsm-process/debug-toolbar`, `org.statewalker.fsm-process/debug-timeline`, `org.statewalker.fsm-process/debug-history`, `org.statewalker.fsm-process/debug-tree`, `org.statewalker.fsm-process/debug-chart`, `org.statewalker.fsm-process/debug-data`, `org.statewalker.fsm-process/debug-watches`, `org.statewalker.fsm-process/debug-breakpoints`, `org.statewalker.fsm-process/debug-held`, `org.statewalker.fsm-process/debug-console`, `org.statewalker.fsm-process/debug`

**Menu items and keys**

- View: Processes (`show-processes`); Runs (`show-runs`); Debugger (`show-debugger`)

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.fsm-process/library` | `"apps"` | no |
| `org.statewalker.fsm-process/agents` | `"scripted"` | no |

**Halves**

- Server half (its fragment instance): `useLibrary`, `useAgents`, `agentStep`, `processes`, `start`, `jobRuns`, `jobRun`, `requests`, `processOf`, `runs`, `run`, `answer`, `decline`, `upload`, `archive`, `importRun`, `files`, `readFile`, `terminate`, `cancel`, `debugRead`, `debugAct`, `debugRun`, `debugControl`, `alarm`.
- Client half (`../client/client.tsx`): the components `ProcessLibrary`, `RunList`, `RunView`, `RequestView`, `DebugTargets`, `RunToolbar`, `FlameChart`, `HistoryList`, `RunTree`, `StateChart`, `DataPanel`, `WatchesPanel`, `BreakpointsPanel`, `HeldEventsPanel`, `QueryConsole`, `ProcessDebugger`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- Who may do what (`src/members.ts`): a command or an action acts as its caller, with their level on the app runtime now (`runtime.principal()`, through their own grant or their team's); a view reads as its member (`params.user`) as the runtime knows them at each load (`runtime.member`), never with the level they had when it opened. A reader sees, a writer starts runs, answers or declines the requests of its own runs and cancels them, and an owner (`admin`) also answers anyone's requests, terminates any run, debugs, and imports a registered run. A run's requests are addressed to its owner (`addressedTo`, `src/engine.ts`; statewalker/statewalker-root#788): another member sees none of them (its runs and run views list no request, answering one is `No request …`), and an agent acts as its user, never as more. `processes`, `runs`, `start`, `answer`, `decline`, `cancel`, `terminate` and `download-files` (an instance's files as one zip or tar.gz archive, now or at a history entry) are exposed to agents and the JSON API; the views are people's.
- The runtime's path rules narrow both by the processes and runs they name: a process is `fsm-process://<process>`, a run `fsm-process://<process>/<run>` (`processUri`, `runUri`), so a rule on a process covers its runs. Hidden there, a process or a run is missing for that member (not listed, `No run …`); a rule giving less than their level asks the engine with that level (a process read-only for a writer is not theirs to start, its runs not theirs to answer or cancel). A view the member may no longer read shows the refusal as its status, its data emptied, and each view reaches only its member's connections.
- The explorer's views, each opened per member (`viewPrefixes`: `fsm-processes-<user>`, `fsm-runs-<user>`, `fsm-run-<user>-<run>`): the library (the processes the member may start, with their parameters), the Start form, the runs, and one run (its instances, open requests and its processes' charts). Their contract (`EXPLORER_COMPONENTS`, `EXPLORER_ACTIONS`, `LibraryProcess`, `RunInfo`, `RunModel`, `OpenRequest`) is the engine explorer's.
- A run's open requests as views (statewalker/statewalker-root#788; ADR fsm-process-engine-as-fragment, point 6): each open request is a view of its own (`request`, `fsm-request-<user>-<run>-<instance>-<key>`): its run and its form (approve or reject, a questions form, files to upload, or a decline with a reason), drawn by the client half's `RequestView` in the column right of the editors. The runtime half (`src/requests.ts`) opens it for the request's addressee as the request opens, tells them once with a notification of theirs alone (`Workbench.notify`, its Open button running `open-request`), and closes it once the request is answered, here or anywhere else. An admin opens one from the runs (a request's link), the run (Open the request) or `open-request`; anyone else has no such request to open. The runtime's view hub keeps the views, so a page that connects again, even after the runtime slept, gets its open requests back. The instance keeps which requests were told, so each is told once, whether the runtime half hears of it after an act or a timer: when the instance's alarm moves its runs, its server half sends `runs-moved` (`ctx.emit`), which wakes the runtime and brings the views, the notifications and the Jobs views in line with nobody acting on it (a run a timer ends tells its starter: statewalker/statewalker-platform#454).
- Beside `ask-user` and the Workbench's dialogs (statewalker/statewalker-platform#149): a dialog is an ephemeral question of a call in progress, shown on the page that waits and gone with it; an engine request is the run's durable form data, kept by the engine until it is answered, across reloads and restarts, and answered in its view (or the run's, or by `answer`). An agent state asks a person through an engine request, never a dialog.
- A run's debugger as one view (`debug`, statewalker/statewalker-platform#483), opened from a run's view (Debug) and from the targets' Debug on a run: the process debugger prototype's variant F. Flame tracks across the top (a track per process instance, zoomed with the wheel and panned by dragging, the playhead's knob dragged with Dragology onto a step), the processes and their states as one tree beside the picked state and the chart of its sub-states (the process explorer prototype's state chart, laid out by `@statewalker/fsm-charts`), the event log, and the debug panel (step into, over, out and back, continue and pause, F5/F10/F11/⇧F11/F9; the events the engine holds and those it may be forced to take; watches, breakpoints with conditions, the scope, spawn and event breakpoints). The server half holds the session in the view object (`src/debug-view.ts`): the run's model built from its history and charts (`src/debug-model.ts`, shared types in `src/debug-run.ts`), the cursor, the pick, breakpoints and watches, evaluated with CEL at the cursor; the page only draws it and sends each command as the view's action. On a live run, steps at its edge and breakpoints are the engine's; a cursor moved back is paused there. Process UI opens the run's own view in a tab of its own.
- The debugger's views (an owner's): the targets to debug (runs and definitions) and one view per panel of the engine's debugger contract (Run control, timeline, history, tree, chart, data, watches, breakpoints, held events, console), opened from a run's view (Debug), View › Debugger or `open-debugger`. Each holds its panel's fields and `context` and answers its actions; the contract's constants (`DEBUGGER_PANELS`, `DEBUGGER_FIELDS`, `DEBUGGER_ACTIONS`) are mirrored in `api.ts` for the page and checked against the engine's.
- The setting `library` picks the library set the runtime runs: `apps` (default) or `examples`, set by the application. A set switches only while no run is live in the instance's engine.
- The server half: the engine, one per runtime in the fragment's instance: the run store on the instance's storage (a `sqlite` FilesApi), the clock on the instance's alarm (a sleeping run wakes its evicted instance), the instance as the run lock, the runs left running resumed when the instance wakes. Its ports in the instance are in `src/ports.ts`: `instanceFiles`, the engine's files in the instance's storage; `instanceLoader`, a bundle's module through the host's Worker Loader where the instance has one, else `import()`. The engine's conformance scenarios run on the same ports on every host (below). The fragment declares no Worker Loader yet, so a bundle beyond its built library loads through `import()`, which workerd and Cloudflare refuse (#448). The conformance test fragment declares one, so it tests that branch instead. What the views show is the engine's own projection (`readRuns`, `readRun`, `openRequests`).
- Agent states (statewalker/statewalker-root#789): the engine's agent-adapter port is given in the server half by the adapters `scripted` (the bundles' stand-ins), `recorded` (an alternative's replay of the run it branched from) and `model` (`src/agents.ts`), whose agent is the application's model provider. The setting `agents` (`scripted` by default, or `model`) picks the adapter of the agent states that neither their chart (`agent.adapter`) nor their run binds. On `model`, the agent's loop runs in the instance, beside the engine and its tools: the engine's `ask` and `read_data`, `Read` and `Write` on the call's files where the state lists them, and `finish`, whose input is the state's declared outputs. Each step goes to the runtime half (`ctx.emit`, which wakes the app runtime) and back (the server method `agentStep`), at most 2 minutes or until the call is cancelled; at most 24 steps a call. The adapter resumes: an `ask` ends the call's turn, and the person's answer starts the next turn from the call's transcript, rendered as the conversation, even after the instance slept.
- The runtime half (`src/model.ts`) steps the model through `ModelProxy`, the model proxy fragment's adapter (org.statewalker.model-proxy, statewalker/statewalker-platform#847), which puts the key from the runtime owner's vault into that one call. The fragment holds no key, endpoint or token: only the step goes to the runtime half, and only the provider's answer, the key cut out of it, comes back. An agent gets no more than its run's owner: a step runs only while the owner is a member who may write the run (their level now, narrowed by the path rules on `fsm-process://<process>/<run>`); otherwise, as without a provider, the agent state fails, its reason in the run's history.
- The libraries are built by the engine's build into `src/library/<set>/` (`UPDATE_LIBRARY=1` with `tests/library.test.ts` writes them), each process's code a module of the Worker, so no host needs eval; the engine's agent states play their bundle's scripted stand-ins. `examples` holds fsm.process's example processes with their scripted answers and DocSite's registered run. `apps` holds `greet` (ends at once), `nap` (sleeps a second), `review` (its `title` required; waits on one approval), `remind` (sleeps a second, then asks for an approval) and statewalker-fsm's apps' processes (Hello, Pair, Expense; Steps, Trio, Crowd, Notes, Batch, Item).
- Its runs are jobs in the Jobs views (statewalker/statewalker-root#885; ADR jobs-as-workflows, decision 6): its runtime half's `start` provides them to the runtime's job index (`src/jobs.ts`, core.kernel's `JobSource`), so system.jobs lists, reads and cancels them beside the Workflows' jobs, under the same rules: the run's owner and admins see and cancel it, an agent cancels only the runs it started (the server half keeps which agent started a run), and a path rule hiding a run hides its job too. A run is the job `org.statewalker.fsm-process:<run>`, titled `<process> <run>`; its status is the run's as its view shows it (`completed` → `complete`, `failed` → `errored`, `cancelled` and `terminated` → `cancelled`, else `running`), its log the run's history, one line per entry as the debugger's History panel lists it, read as the caller. A live run with an open request waits on a person (`waitsOn: "request"`, statewalker/statewalker-root#922), and the Jobs views show it, until the request is answered. A cancel from the Jobs views is the fragment's own (the engine's cancel, as the caller), and its views read again. The index hears a run's change where the fragment's views are refreshed, and on each list or read of its jobs; a run that ends while nobody acts on the runtime (a timer) is told at the next one.
- The client half draws the library, the runs (each open request a link to its view), one run (requests approved, rejected, answered from a form or with files, or declined with a reason; the files a state shows, previewed; Cancel; Terminate behind a confirmation; Debug; Open the request), one request (`RequestView`: its run, its form, Open the run), and the debugger's targets and panels, a finished run's live acts disabled. Each offers only what the view's member may do (`can`).

## Requires

- `@statewalker/core.kernel` (with `./a2ui`), `@statewalker/system.l10n` (`L10n`: its texts, the `labels` of each view), the runtime's `Views`.
- `@statewalker/fragment.model-proxy` (`ModelProxy`): the model provider the `model` adapter steps, where the application has it (the model proxy fragment, or another fragment providing its token). The fragment uses it as `org.statewalker.assistant` does, not in its `requires`: an application whose agent states play their scripted stand-ins (`agents: "scripted"`, the default) needs no provider, and one that runs them on `model` without it gets the reason in each run. No new host binding was needed: the model proxy's adapter already fills the key from the owner's vault in the runtime half, and the instance's events (`ctx.emit`) reach that half, waking it.
- `@statewalker/fsm.process`, the engine, through the catalog, installed from `vendor/statewalker-fsm/` by the root's `pnpm.overrides` (packed at a commit of statewalker-fsm's main until it is published on npm).
- For the client half: `@statewalker/core.workbench.view-shadcn`, `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`, React as a peer.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import fsmProcess from "@statewalker/fragment.fsm-process";
import { AnswerRequest, StartRun } from "@statewalker/fragment.fsm-process/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, fsmProcess], { owner: "alice" });
const review = await app.run(StartRun, { process: "review", params: { title: "Q4 report" } });
// { run: "r0001", process: "review", owner: { id: "alice" }, status: "running", … }
await app.run(AnswerRequest, { run: review.run, key: "approved", value: true });
// { run: "r0001", status: "completed", … }
```

To run its agent states on the model provider, an application lists `org.statewalker.model-proxy` beside it and sets the fragment's `agents` setting to `model`; the runtime's owner sets the provider's endpoint and key there:

```ts
import modelProxy from "@statewalker/fragment.model-proxy";

const app = await testApplication([l10n, workbench, modelProxy, fsmProcess], {
  owner: "alice",
  settings: {
    "org.statewalker.fsm-process/library": "examples",
    "org.statewalker.fsm-process/agents": "model",
  },
});
const summary = await app.run(StartRun, { process: "Summarize" });
await app.run(AnswerRequest, {
  run: summary.run,
  key: "source",
  value: { text: "The nightly build failed for three days.", audience: "managers" },
});
// Draft ran on the model provider; the run waits on its review
```

An application includes it by listing `org.statewalker.fsm-process` in `Application.fragments` and opens its views by its layout (`apps/processes`: `show-runs`, `show-processes`); a person opens View › Processes, an agent calls `org.statewalker.fsm-process/start` with `{ process: "greet" }`.

## Test

- `tests/app.test.ts`, on its own test application (the fragment, `system.l10n`, `system.workbench`), through the edge: the library, a run started by command and its views, cancelled, kept across a sleep; a request answered, another declined with a reason; members by level; the commands agents may call.
- `tests/engine.test.ts`: levels mapped onto the engine's acts; required parameters, answer, decline, terminate (an owner's), cancel (one's own); a call's level its own; runs resumed by the next instance; a sleeping run waking its evicted instance with its alarm; the debugger an owner's, a definition started paused and stepped to a breakpoint; uploads staged for the right instance; importing a registered run, checked whole first; a library set switching only while no run is live.
- `tests/access.test.ts`, through the commands: a member's views read with their level now, a team's grant in calls and views, the acts of each level, path rules naming a process or a run, and one member's views never on another's connection.
- `tests/conformance.test.ts` (statewalker/statewalker-root#790): every scenario of the engine's conformance suite (`@statewalker/fsm.process/conformance`), and again in the replay-everything mode where it is marked so, run in the instance of a dedicated test application (`tests/conformance/`) on the fragment's ports, through its commands, on the Node host in this process. `node tests/conformance/run.ts <host>` runs the same on `node`, `workerd`, `cellb`, `bun` and `browser`, in the CI matrix (below).
- `tests/jobs.test.ts`, on its jobs test application (`tests/jobs/app.ts`: the fragment, `system.jobs`, `system.l10n`, `system.workbench`) through the Jobs commands: a member's run in their Jobs list, its status and log as the run's view and the debugger's History panel show them, read by its owner and admins only; cancelled from the Jobs views through the engine by its owner or an admin, an agent's by that agent alone; a run with an open request waiting on a person in the list, the job and the Jobs view until answered; a member's Jobs list stale as their run moves on, and its owner notified when it ends, a timer's end too (#454). The processes application's host scenario (`apps/processes/scripts/processes.ts`) checks the same on every host.
- `tests/requests.test.ts`, through the commands and the views' actions, by several members: a request a run opens notifies its addressee and opens as their view, is answered there and the run moves on, the view closing; one a timer opens, with nobody acting, the same; opened from the runs and the run, declined with a reason; only its addressee or an admin opens and answers it; a page connecting again, after the runtime slept, gets its request views back. `tests/access.test.ts` adds a writer's and an agent's reach (their own runs' requests alone).
- `tests/agents.test.ts`, on a test application with the `examples` set on `agents: "model"` and a scripted stand-in of the model provider (`tests/agents/model.ts`: a test fragment providing `ModelProxy`), through the commands: Summarize's Draft on the model (its prompt, its tools, `finish` with the declared outputs, each tool's answer the next step's message), then approved; Triage's agent asks, and the answer resumes the call from its transcript; the scripted stand-ins stay the default; without a provider, and for an owner a rule leaves read-only, the agent state fails with the reason. `node tests/agents/run.ts <host>` runs Summarize and Triage on `node`, `workerd` and `browser` (the host restarted while the agent's question waits), in the CI matrix as `fsm-process agents (<host>)`.
- `tests/library.test.ts`: `src/library/<set>/` is the build of its sources.
- `tests/contract.test.ts`: the fragment and its api, its client half; the debugger's contract is the engine's; it holds no API key (no secret setting, no vault, no provider's header in its code or package).
- `tests/debug-view.test.ts`: a run's debugger view: its run model, steps and paths below the root; step, jump, back, restart, a breakpoint and its condition stopping Continue; a run's instances and what each spawned; the pick; watches at the cursor; a cursor moved back from a live edge paused; Process UI.
- `tests/debug-client.test.tsx` (jsdom): the debugger drawn as variant F on a run's model (header, tracks, the States view with its chart, the debug panel), its commands sent as the view's actions, a live run's held events released, a refusal shown.
- `tests/client.test.tsx` (jsdom): the client half and the debugger's panels; Run control is the kit's `Toolbar` (one tab stop, the arrow keys) and the run tree its `Tree` (instances and groups as treeitems, a click or Enter picks an instance, a group asks the runtime to expand or collapse).

The explorer's views, ownership, levels and languages on the processes application run in `apps/processes/tests/fsm-process.test.ts`, and its end-to-end tests in `apps/processes/tests/processes-app.test.ts`. `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 7 of 8: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.kernel`](../../packages/core.kernel), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`org.statewalker.model-proxy`](../org.statewalker.model-proxy), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench), [`ui.view.shadcn`](../../packages-react/ui.view.shadcn).
- Used by: [`apps/processes`](../../apps/processes).
<!-- layer:end -->

## Conformance on the hosts

The engine's conformance scenarios (statewalker-fsm's `@statewalker/fsm.process/conformance`, 170 of them, 144 also in the replay-everything mode) run against this fragment's server half on each host of the platform, in the CI matrix's `fsm-process conformance (<host>)` jobs (statewalker/statewalker-root#790). The test application in [`tests/conformance/`](tests/conformance) is one test fragment whose server method runs a scenario in its instance, on the ports the engine runs on there: each run store the engine's files in the instance's `sqlite` storage, the process loader the host's Worker Loader where it has one (workerd, CellB; the test fragment declares it, the fragment itself not yet: #448), the scale scenarios at the CI size. The scenarios build their own libraries: their bundler is the test runner's esbuild, posted to over HTTP (`tests/conformance/bundler.ts`), as statewalker-fsm's own workerd suite reaches it.

```sh
node tests/conformance/run.ts workerd   # or node, cellb, bun, browser; CONFORMANCE_ONLY=<regex> for some
```

Every scenario passes on every host but these, listed with their reasons in [`tests/conformance/expected.ts`](tests/conformance/expected.ts). A run fails when a scenario is not as listed, a listed one that passes included, so the list stays true.

| Scenarios | Hosts | Why |
| --- | --- | --- |
| The six `budgets:` scenarios (five in the replay mode) | all | The fragment's server half runs process code without a step budget (statewalker-fsm#115, statewalker-platform#447): it gives no isolating loader. Neither do the hosts: workerd's open-source server and CellB enforce no Worker's CPU limits, and a browser measures no CPU time. |
| `cancel: past the grace period, the run is terminated`, in the replay mode | all (may pass) | An engine race, statewalker-fsm#476: the replay check restores the run while the cancel's checkpoint is being written, and reads a head commit whose tree does not read back yet. The instance's `sqlite` storage shows it (always on Node, sometimes elsewhere); an in-memory store hides it. |
| `files: an upload over the request's limit is cut off and refused`, both modes | workerd | statewalker/webrun-files#84: the instance's `sqlite` storage compresses what it writes through workerd's native CompressionStream, and the error the written content throws crosses it as a copy, no longer a `FileTransferError`: the engine sees another error than its `size-mismatch` refusal. |
