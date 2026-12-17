# @statewalker/fragment.fsm-process

The FSM process fragment (id `org.statewalker.fsm-process`): the process explorer's surfaces as workbench views opened per principal, drawn by its React client half on the shadcn kit, and the engine's acts granted by the caller's level on the app runtime, over a stand-in engine until the real one lands.

## Provides

- Commands, `org.statewalker.fsm-process/<local>`: `show-processes`, `show-runs`, `open-run` (the caller's views); `processes`, `runs`, `start`, `answer`, `decline`, `cancel`, `terminate` (exposed to agents and the JSON API; `terminate` needs `admin`).
- View types `org.statewalker.fsm-process/library`, `/start`, `/runs`, `/run`, each opened per principal; the explorer's contract (`EXPLORER_COMPONENTS`, `EXPLORER_ACTIONS`, `LibraryProcess`, `RunInfo`, `RunModel`, `OpenRequest`) mirrors `@statewalker/fsm-process.core`'s.
- Menus: View › Processes, View › Runs.
- A server half: the stand-in engine (`engine.ts`) over the instance's kv, with two fixed processes, `greet` (ends at once) and `review` (its `title` required; waits on one request, which is answered or declined with a reason). It is replaced by `@statewalker/fsm-process.core` once that is on npm (statewalker/statewalker-root#785).
- A client half (`client/client.tsx`, React on @statewalker/webrun-views-react and the shadcn kit of @statewalker/ui.view.shadcn): `ProcessLibrary`, `RunList` and `RunView`, the names of the engine's own components (`EXPLORER_COMPONENTS`), drawing the library, the runs and one run (its requests approved, rejected, answered or declined with a reason; Cancel; Terminate behind an AlertDialog). Each offers only what the view's member may do (`can`, the engine's policy for their level). The Start form is basic components, as the engine's is. No settings.

## Requires

- `@statewalker/core.kernel` (with `./a2ui`), `@statewalker/system.l10n` (its texts, `labels` of each view); its client half: `@statewalker/core.workbench.view-shadcn`, `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`, React as a peer.
- The tokens in its `requires`: `L10n`, `Views`.

## Use

An application lists it in its catalog; a person opens View › Processes, an agent calls `org.statewalker.fsm-process/start` with `{ process: "greet" }`. Who may do what comes from the caller's level on the app runtime: a reader sees, a writer starts runs, answers or declines their requests and cancels its own runs, an owner (`admin`) also terminates any run.

## Test

`tests/contract.test.ts` (the fragment and its api), `tests/engine.test.ts` (levels map onto the engine; required parameters, answer, decline, terminate) and `tests/client.test.tsx` (the client half in jsdom). The explorer's views, ownership, levels and languages run in `apps/platform-model/test/fsm-process.test.ts`; the processes application's end-to-end tests (statewalker-fsm's explorer tests the stand-in can run) in `apps/platform-model/test/processes-app.test.ts`, on every host in its scenario (`scripts/processes.ts`), and by clicks in the browser. `pnpm test`.
