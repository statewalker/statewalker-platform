# @statewalker/fragment.fsm-process

The FSM process fragment (id `org.statewalker.fsm-process`): the process explorer's surfaces as workbench views opened per principal, and the engine's acts granted by the caller's level on the app runtime, over a stand-in engine until the real one lands.

## Provides

- Commands, `org.statewalker.fsm-process/<local>`: `show-processes`, `show-runs`, `open-run` (the caller's views); `processes`, `runs`, `start`, `answer`, `decline`, `cancel`, `terminate` (exposed to agents and the JSON API; `terminate` needs `admin`).
- View types `org.statewalker.fsm-process/library`, `/start`, `/runs`, `/run`, each opened per principal; the explorer's contract (`EXPLORER_COMPONENTS`, `EXPLORER_ACTIONS`, `LibraryProcess`, `RunInfo`, `RunModel`, `OpenRequest`) mirrors `@statewalker/fsm-process.core`'s.
- Menus: View › Processes, View › Runs.
- A server half: the stand-in engine (`engine.ts`) over the instance's kv, with two fixed processes, `greet` (ends at once) and `review` (its `title` required; waits on one request, which is answered or declined with a reason). It is replaced by `@statewalker/fsm-process.core` once that is on npm (statewalker/statewalker-root#785).
- No settings or client half yet: the views use the basic components until the engine's own arrive.

## Requires

- `@statewalker/core.kernel` (with `./a2ui`).
- The token in its `requires`: `Views`.

## Use

An application lists it in its catalog; a person opens View › Processes, an agent calls `org.statewalker.fsm-process/start` with `{ process: "greet" }`. Who may do what comes from the caller's level on the app runtime: a reader sees, a writer starts runs, answers or declines their requests and cancels its own runs, an owner (`admin`) also terminates any run.

## Test

`tests/contract.test.ts` (the fragment and its api) and `tests/engine.test.ts` (levels map onto the engine). The explorer's views, ownership and levels run in `apps/platform-model/test/fsm-process.test.ts`. `pnpm test`.
