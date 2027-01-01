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
  validate,
} from "@statewalker/core.sdk";
import {
  AnswerRequest,
  CancelRun,
  DeclineRequest,
  DownloadFiles,
  Engine,
  ImportRun,
  LIBRARY_TYPE,
  ListProcesses,
  ListRuns,
  OpenDebugger,
  OpenRequestView,
  OpenRun,
  RUN_TYPE,
  RUNS_TYPE,
  type RunFixture,
  type RunView,
  ShowDebugger,
  ShowProcesses,
  ShowRuns,
  StartRun,
  TARGETS_TYPE,
  TerminateRun,
} from "./api.js";
import { debugIds, openDebugger, targetFrom } from "./debugger.js";
import { callerOf, onRun, toStart, visibleRuns } from "./members.js";
import { unknownPerson } from "./people.js";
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

/** `schema` as the engine holds an answer to it: with no field that it does not name. */
const closed = (schema: object) => ({ ...schema, additionalProperties: false });

/** What keeps `value` from answering `asked`, by its schema; undefined when it fits. */
function unfit(asked: RunView["requests"][number], value: unknown): string | undefined {
  // an approval's yes or no is its decision; anything but an object is a one-field answer (accept)
  if (!asked.schema || (asked.kind === "approval" && typeof value === "boolean")) return undefined;
  const given = value && typeof value === "object" ? value : { answer: value };
  const wrong = validate(closed(asked.schema) as never, given);
  return wrong.length ? wrong.map((e) => `${e.at}: ${e.message}`).join("; ") : undefined;
}

export const commands = [
  command(
    ShowProcesses,
    async (scope) => ({ surfaceId: await openFor(scope, LIBRARY_TYPE, viewIds.library) }),
    { menu: { menu: "view", group: "activity", order: 1, icon: "workflow" } },
  ),
  command(
    ShowRuns,
    async (scope) => ({ surfaceId: await openFor(scope, RUNS_TYPE, viewIds.runs) }),
    { menu: { menu: "view", group: "activity", order: 2, icon: "history" } },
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
    { menu: { menu: "view", group: "activity", order: 3, icon: "eye" } },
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
      const engine = scope.get(Engine);
      const runs = visibleRuns(caller, await engine.runs(caller.who));
      // a run that waits says what its answers must be: an agent has no form to read it from
      return Promise.all(
        runs.map(async (r) => {
          if (!r.requests.length) return r;
          const { requests } = await engine.run(caller.who, r.run);
          return {
            ...r,
            requests: r.requests.map((q) => {
              const form = requests.find((f) => f.instance === q.instance && f.key === q.key);
              return {
                ...q,
                ...(form?.schema ? { schema: closed(form.schema) } : {}),
                ...(form?.options ? { options: form.options } : {}),
              };
            }),
          };
        }),
      );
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
    engineAct(StartRun, async () => {
      const unknown = unknownPerson(scope.workspace, params ?? {});
      if (unknown) throw new RangeError(unknown);
      return scope.get(Engine).start(toStart(callerOf(scope), process), process, params);
    }),
  ),
  command(AnswerRequest, (scope, { run, key, value }) =>
    engineAct(AnswerRequest, async () => {
      const who = await onRunOf(scope, run);
      const engine = scope.get(Engine);
      // the engine asks again after an answer that does not fit, without a word: a person sees it
      // in the form, a command's caller is told here
      const asked = (await engine.run(who, run)).requests.find((q) => q.key === key);
      const problems = asked && unfit(asked, value);
      if (problems) throw new RangeError(`The answer does not fit what is asked: ${problems}`);
      const unknown =
        typeof value === "object" && value
          ? unknownPerson(scope.workspace, value as Record<string, unknown>)
          : undefined;
      if (unknown) throw new RangeError(unknown);
      return engine.answer(who, run, key, value);
    }),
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
