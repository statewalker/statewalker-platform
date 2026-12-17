# @statewalker/fragment.fsm-process

The FSM process fragment (id `org.statewalker.fsm-process`): the process explorer's surfaces as workbench views opened per principal, drawn by its React client half on the shadcn kit, and the engine's acts granted by the caller's level on the app runtime, on statewalker-fsm's engine (`@statewalker/fsm.process`, pinned) in the fragment's instance: its storage, its alarm and its lock.

## Provides

- Commands, `org.statewalker.fsm-process/<local>`: `show-processes`, `show-runs`, `open-run` (the caller's views); `processes`, `runs`, `start`, `answer`, `decline`, `cancel`, `terminate` (exposed to agents and the JSON API; `terminate` needs `admin`).
- View types `org.statewalker.fsm-process/library`, `/start`, `/runs`, `/run`, each opened per principal; the explorer's contract (`EXPLORER_COMPONENTS`, `EXPLORER_ACTIONS`, `LibraryProcess`, `RunInfo`, `RunModel`, `OpenRequest`) is the engine explorer's (its types are `@statewalker/fsm.process`'s).
- Menus: View › Processes, View › Runs.
- A server half (`server.ts`, `engine.ts`; statewalker/statewalker-root#785): statewalker-fsm's engine, one per app runtime in the fragment's instance, as its engine object hosts it: the run store on the instance's storage (a `sqlite` FilesApi, `ctx.files`), the clock on the instance's alarm (`ctx.alarm`, so a sleeping run wakes its evicted instance; its server method `alarm` fires the timers), the instance as the run lock, the runs left running resumed when the instance wakes. What the views show is the engine's own projection (`readRuns`, `readRun`, `openRequests`). Its library is `processes/`, built by the engine's build into `src/library/` (`tests/library.test.ts`; `UPDATE_LIBRARY=1` writes it), each process's code a module of the Worker, so no host needs eval: `greet` (ends at once), `nap` (sleeps a second: its timer) and `review` (its `title` required; waits on one approval, which is approved, rejected or declined with a reason).
- A client half (`client/client.tsx`, React on @statewalker/webrun-views-react and the shadcn kit of @statewalker/ui.view.shadcn): `ProcessLibrary`, `RunList` and `RunView`, the names of the engine's own components (`EXPLORER_COMPONENTS`), drawing the library, the runs and one run (its requests approved, rejected, answered or declined with a reason; Cancel; Terminate behind an AlertDialog). Each offers only what the view's member may do (`can`, the engine's policy for their level). The Start form is basic components, as the engine's is. No settings.

## Requires

- `@statewalker/core.kernel` (with `./a2ui`), `@statewalker/system.l10n` (its texts, `labels` of each view); `@statewalker/fsm.process`, the engine, through the catalog, installed from `vendor/statewalker-fsm/` by the root's `pnpm.overrides` (packed at a commit of statewalker-fsm's main: not on npm before its first release, statewalker/statewalker-root#669; it becomes the npm range once 0.1.0 is published); its client half: `@statewalker/core.workbench.view-shadcn`, `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`, React as a peer.
- The tokens in its `requires`: `L10n`, `Views`.

## Use

An application lists it in its catalog; a person opens View › Processes, an agent calls `org.statewalker.fsm-process/start` with `{ process: "greet" }`. Who may do what comes from the caller's level on the app runtime: a reader sees, a writer starts runs, answers or declines their requests and cancels its own runs, an owner (`admin`) also terminates any run.

## Test

`tests/contract.test.ts` (the fragment and its api), `tests/engine.test.ts` (levels map onto the engine; required parameters, answer, decline, terminate, cancel; the runs resumed by the next instance; a run that sleeps wakes its evicted instance with its alarm), `tests/library.test.ts` (the built library) and `tests/client.test.tsx` (the client half in jsdom). The explorer's views, ownership, levels and languages run in `apps/platform-model/test/fsm-process.test.ts`; the processes application's end-to-end tests (statewalker-fsm's explorer tests the stand-in can run) in `apps/platform-model/test/processes-app.test.ts` (with a run that sleeps and wakes with its app runtime), on every host in its scenario (`scripts/processes.ts`), and by clicks in the browser. `pnpm test`.
