// The fragment's commands: its views (opened for the caller) and, for agents and the JSON API,
// the engine's acts. Each acts as its caller (`scope.runtime.principal()`); the engine's policy
// decides by the caller's level.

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
import type { Link, RunFixture } from "./server.js";
import { openFor, refresh, viewIds } from "./views.js";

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
    async (scope, { run }) => ({
      surfaceId: await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run }),
    }),
    "Open Run",
  ),
  command(
    ShowDebugger,
    async (scope) => ({ surfaceId: await openFor(scope, TARGETS_TYPE, debugIds.targets) }),
    "Debugger",
  ),
  command(
    OpenDebugger,
    async (scope, input) => ({ surfaceId: await openDebugger(scope, targetFrom(input)) }),
    "Open Debugger",
  ),
  command(
    ListProcesses,
    async (scope) => (await serverOf(f, scope.workspace)).processes(scope.runtime.principal()),
    "List Processes",
  ),
  command(
    ListRuns,
    async (scope) => (await serverOf(f, scope.workspace)).runs(scope.runtime.principal()),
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
        scope.runtime.principal(),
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
        scope.runtime.principal(),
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
        scope.runtime.principal(),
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
        scope.runtime.principal(),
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
        scope.runtime.principal(),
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
        scope.runtime.principal(),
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
