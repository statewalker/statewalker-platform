// The fragment's commands: its views (opened for the caller) and, for agents and the JSON API,
// the engine's acts. Each acts as its caller (`scope.runtime.principal()`: their level on the
// app runtime now, their own grant or their team's), narrowed by the runtime's path rules on the
// process or the run it names (members.ts); the engine's policy decides by that level.

import { command, menu } from "@statewalker/core.kernel";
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
import { serverOf } from "./link.js";
import { callerOf, onRun, toStart, visibleRuns } from "./members.js";
import type { Link, RunFixture } from "./server.js";
import { openFor, openRequest, refresh, startable, viewIds } from "./views.js";

/** The caller at `run`: their level there; missing where a rule hides it. */
const onRunOf = (f: Link, scope: Parameters<typeof callerOf>[0], run: string) =>
  onRun(f, scope.workspace, callerOf(scope), run);

export const commands = (f: Link) => [
  command(
    ShowProcesses,
    async (scope) => ({ surfaceId: await openFor(scope, LIBRARY_TYPE, viewIds.library) }),
    "Processes",
  ),
  command(
    ShowRuns,
    async (scope) => ({ surfaceId: await openFor(scope, RUNS_TYPE, viewIds.runs) }),
    "Runs",
  ),
  command(
    OpenRun,
    async (scope, { run }) => {
      await onRunOf(f, scope, run);
      return { surfaceId: await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run }) };
    },
    "Open Run",
  ),
  command(
    OpenRequestView,
    async (scope, ref) => ({ surfaceId: await openRequest(f, scope, ref) }),
    "Open Request",
  ),
  command(
    ShowDebugger,
    async (scope) => ({ surfaceId: await openFor(scope, TARGETS_TYPE, debugIds.targets) }),
    "Debugger",
  ),
  command(
    OpenDebugger,
    async (scope, input) => ({ surfaceId: await openDebugger(f, scope, targetFrom(input)) }),
    "Open Debugger",
  ),
  command(
    ListProcesses,
    async (scope) => {
      const caller = callerOf(scope);
      return startable(caller, await (await serverOf(f, scope.workspace)).processes(caller.who));
    },
    "List Processes",
  ),
  command(
    ListRuns,
    async (scope) => {
      const caller = callerOf(scope);
      return visibleRuns(caller, await (await serverOf(f, scope.workspace)).runs(caller.who));
    },
    "List Runs",
  ),
  command(
    ImportRun,
    async (scope, fixture) => {
      const imported = await (await serverOf(f, scope.workspace)).importRun(
        scope.runtime.principal(),
        fixture as unknown as RunFixture,
      );
      await refresh(scope.workspace);
      return imported;
    },
    "Import Run",
  ),
  command(
    DownloadFiles,
    async (scope, { run, instance, format, at }) => {
      if (format !== "zip" && format !== "tar.gz") throw new RangeError(`No format ${format}`);
      return (await serverOf(f, scope.workspace)).archive(
        await onRunOf(f, scope, run),
        run,
        instance,
        format,
        at,
      );
    },
    "Download Files",
  ),
  command(
    StartRun,
    async (scope, { process, params }) => {
      const run = await (await serverOf(f, scope.workspace)).start(
        toStart(callerOf(scope), process),
        process,
        params,
      );
      await refresh(scope.workspace);
      return run;
    },
    "Start Run",
  ),
  command(
    AnswerRequest,
    async (scope, { run, key, value }) => {
      const answered = await (await serverOf(f, scope.workspace)).answer(
        await onRunOf(f, scope, run),
        run,
        key,
        value,
      );
      await refresh(scope.workspace);
      return answered;
    },
    "Answer Request",
  ),
  command(
    DeclineRequest,
    async (scope, { run, key, reason }) => {
      const declined = await (await serverOf(f, scope.workspace)).decline(
        await onRunOf(f, scope, run),
        run,
        key,
        reason,
      );
      await refresh(scope.workspace);
      return declined;
    },
    "Decline Request",
  ),
  command(
    TerminateRun,
    async (scope, { run }) => {
      const terminated = await (await serverOf(f, scope.workspace)).terminate(
        await onRunOf(f, scope, run),
        run,
      );
      await refresh(scope.workspace);
      return terminated;
    },
    "Terminate Run",
  ),
  command(
    CancelRun,
    async (scope, { run }) => {
      const cancelled = await (await serverOf(f, scope.workspace)).cancel(
        await onRunOf(f, scope, run),
        run,
      );
      await refresh(scope.workspace);
      return cancelled;
    },
    "Cancel Run",
  ),
];

export const menus = () => [
  menu(ShowProcesses, { menu: "view", title: "Processes", group: "5", icon: "workflow" }),
  menu(ShowRuns, { menu: "view", title: "Runs", group: "5", icon: "list" }),
  menu(ShowDebugger, { menu: "view", title: "Debugger", group: "5", icon: "eye" }),
];
