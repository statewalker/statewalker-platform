// The fragment's commands, each one declaration with its menu items (ADR
// fragment-declaration-api): its views (opened for the caller) and, for agents and the JSON API,
// the engine's acts. Each acts as its caller (`scope.runtime.principal()`: their level on the
// app runtime now, their own grant or their team's), narrowed by the runtime's path rules on the
// process or the run it names (members.ts); the engine's policy decides by that level. The server
// part is reached only through the `Engine` adapter (link.ts), which announces the acts that move
// the runs. What the engine refuses is answered as a declared error: `not-found` for a run, a
// request or a process the caller does not see, `refused` for an act it refuses, each with the
// engine's reason.

import {
  CommandFailure,
  type CommandToken,
  type Ctx,
  command,
  fail,
} from "@statewalker/core.kernel";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  DownloadFiles,
  ImportRun,
  LIBRARY_TYPE,
  ListProcesses,
  ListRuns,
  OpenDebugger,
  OpenRequestView,
  OpenRun,
  RUN_TYPE,
  RUNS_TYPE,
  ShowDebugger,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TARGETS_TYPE,
  TerminateRun,
} from "./api.js";
import { debugIds, openDebugger, targetFrom } from "./debugger.js";
import { Engine } from "./link.js";
import { callerOf, onRun, toStart, visibleRuns } from "./members.js";
import type { RunFixture } from "./server.js";
import { openFor, openRequest, startable, viewIds } from "./views.js";

/** The caller at `run`: their level there; missing where a rule hides it. */
const onRunOf = (scope: Ctx, run: string) =>
  onRun(scope.get(Engine), scope.workspace, callerOf(scope), run);

/** A token whose errors are the engine's: `not-found` and `refused`, each with its reason. */
// biome-ignore lint/suspicious/noExplicitAny: any of the fragment's tokens with these errors
type Any = any;
type EngineToken = CommandToken<
  Any,
  Any,
  { "not-found": { reason: string }; refused: { reason: string } }
>;

/** Runs `act`; what the engine (or the fragment's checks) refuses becomes `token`'s declared
 * `not-found` (a run, a request or a process the caller does not see) or `refused`, with the
 * engine's reason, its coded refusals too (a file transfer's `not-found` or `gone` is
 * `not-found`, any other `refused`). The runtime's own refusals (access: a `status`) and declared
 * failures (`CommandFailure`) pass. */
async function engineAct<R>(token: EngineToken, act: () => Promise<R>): Promise<R> {
  try {
    return await act();
  } catch (e) {
    if (!(e instanceof Error) || e instanceof CommandFailure || "status" in e) throw e;
    const reason = e.message;
    // the engine's own coded refusals (FileTransferError, SharedWriteError) keep their reason too
    const code = (e as { code?: unknown }).code;
    const missing =
      code === "not-found" || code === "gone" || /^No (run|request|process)\b/.test(reason);
    return fail(token, missing ? "not-found" : "refused", { reason });
  }
}

export const commands = () => [
  command(
    ShowProcesses,
    async (scope) => ({ surfaceId: await openFor(scope, LIBRARY_TYPE, viewIds.library) }),
    { menu: { menu: "view", group: "5", icon: "workflow" } },
  ),
  command(
    ShowRuns,
    async (scope) => ({ surfaceId: await openFor(scope, RUNS_TYPE, viewIds.runs) }),
    { menu: { menu: "view", group: "5", icon: "list" } },
  ),
  command(OpenRun, (scope, { run }) =>
    engineAct(OpenRun, async () => {
      await onRunOf(scope, run);
      return { surfaceId: await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run }) };
    }),
  ),
  command(OpenRequestView, (scope, ref) =>
    engineAct(OpenRequestView, async () => ({ surfaceId: await openRequest(scope, ref) })),
  ),
  command(
    ShowDebugger,
    async (scope) => ({ surfaceId: await openFor(scope, TARGETS_TYPE, debugIds.targets) }),
    { menu: { menu: "view", group: "5", icon: "eye" } },
  ),
  command(OpenDebugger, (scope, input) =>
    engineAct(OpenDebugger, async () => ({
      surfaceId: await openDebugger(scope, targetFrom(input)),
    })),
  ),
  command(ListProcesses, (scope) =>
    engineAct(ListProcesses, async () => {
      const caller = callerOf(scope);
      return startable(caller, await scope.get(Engine).processes(caller.who));
    }),
  ),
  command(ListRuns, (scope) =>
    engineAct(ListRuns, async () => {
      const caller = callerOf(scope);
      return visibleRuns(caller, await scope.get(Engine).runs(caller.who));
    }),
  ),
  command(ImportRun, (scope, fixture) =>
    engineAct(ImportRun, () =>
      scope.get(Engine).importRun(scope.runtime.principal(), fixture as unknown as RunFixture),
    ),
  ),
  command(DownloadFiles, (scope, { run, instance, format, at }) =>
    engineAct(DownloadFiles, async () =>
      scope.get(Engine).archive(await onRunOf(scope, run), run, instance, format, at),
    ),
  ),
  command(StartRun, (scope, { process, params }) =>
    engineAct(StartRun, () =>
      scope.get(Engine).start(toStart(callerOf(scope), process), process, params),
    ),
  ),
  command(AnswerRequest, (scope, { run, key, value }) =>
    engineAct(AnswerRequest, async () =>
      scope.get(Engine).answer(await onRunOf(scope, run), run, key, value),
    ),
  ),
  command(DeclineRequest, (scope, { run, key, reason }) =>
    engineAct(DeclineRequest, async () =>
      scope.get(Engine).decline(await onRunOf(scope, run), run, key, reason),
    ),
  ),
  command(TerminateRun, (scope, { run }) =>
    engineAct(TerminateRun, async () =>
      scope.get(Engine).terminate(await onRunOf(scope, run), run),
    ),
  ),
  command(CancelRun, (scope, { run }) =>
    engineAct(CancelRun, async () => scope.get(Engine).cancel(await onRunOf(scope, run), run)),
  ),
];
