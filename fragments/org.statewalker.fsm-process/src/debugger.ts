// The debugger's panels as workbench views (statewalker-root#786, ADR
// fsm-process-engine-as-fragment): one view type per panel of the engine's debugger contract
// (`DEBUGGER_PANELS`), each its own view, opened per principal for a target (a run, or a process
// definition) from the run's view, the Runs, or the debugger's targets (View › Debugger). Each
// view holds the contract's fields of its panel and `context`, read by the engine's projection
// (server.ts `debugRead`), and answers the panel's actions (`debugAct`). An owner's (`run.debug`,
// `run.control`): the commands that open them need `admin`, and the server refuses any other level.
// A panel reads as its member at their level now, narrowed by the rules that name its run or its
// process (members.ts, statewalker/statewalker-root#787): a member demoted since sees the refusal,
// not what they read as an owner.

import {
  type Ctx,
  changeWhen,
  type Principal,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import type { View } from "@statewalker/core.kernel/views";
import {
  DEBUGGER_ACTIONS,
  DEBUGGER_FIELDS,
  DEBUGGER_PANEL_NAMES,
  DEBUGGER_PANELS,
  type DebuggerPanel,
  type DebuggerTarget,
  debugType,
  Engine,
  type EngineApi,
  viewPrefixes as P,
  processUri,
  RunsChanged,
  TARGETS_COMPONENT,
  TARGETS_TYPE,
} from "./api.js";
import { callerOf, type Member, onProcess, onRun, visibleRuns } from "./members.js";
import { loadAs, openFor } from "./views.js";

/** `RunsChanged` for a view of one run (`params.run`, a run's debugger): it reloads for a change
 * of its run, or of every run (no `run`); a view of no run (a definition's debugger), for every
 * change (statewalker-platform#554). */
export const ItsRunChanged = changeWhen(
  RunsChanged,
  (payload, params) => !payload.run || !params.run || payload.run === params.run,
);

const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

/** A target as a part of a view id. */
const targetPart = (target: DebuggerTarget) =>
  "run" in target ? `run-${part(target.run)}` : `def-${part(target.process)}`;

export const debugIds = {
  targets: (user: string) => `${P.targets}${part(user)}`,
  panel: (user: string, target: DebuggerTarget, panel: DebuggerPanel) =>
    `${P.debug}${part(user)}-${targetPart(target)}-${panel}`,
};

/** The panels' titles. */
const PANEL_TITLES: Record<DebuggerPanel, string> = {
  toolbar: "Run control",
  timeline: "Timeline",
  history: "History",
  tree: "Run tree",
  chart: "State chart",
  data: "Data",
  watches: "Watches",
  breakpoints: "Breakpoints",
  held: "Held events",
  console: "Query console",
};

/** `member` at a debugger's target: its run's or its process's level for them; missing where a
 * rule hides it. */
const onTarget = (
  engine: EngineApi,
  workspace: Workspace,
  member: Member,
  target: DebuggerTarget,
): Promise<Principal> =>
  "run" in target
    ? onRun(engine, workspace, member, target.run)
    : Promise.resolve(onProcess(member, target.process));

const targetOf = (view: View): DebuggerTarget =>
  view.params.run ? { run: String(view.params.run) } : { process: String(view.params.process) };

/** A target from a command's or an action's input: a run, or a process definition. */
export function targetFrom(input: { run?: unknown; process?: unknown }): DebuggerTarget {
  if (typeof input.run === "string" && input.run) return { run: input.run };
  if (typeof input.process === "string" && input.process) return { process: input.process };
  throw new RangeError("Debug a run or a process");
}

/** Opens every panel of the debugger of `target` for the caller of `scope`; Run control comes to
 * the front. Resolves its id. A target a rule hides from the caller is missing. */
export async function openDebugger(scope: Ctx, target: DebuggerTarget): Promise<string> {
  await onTarget(scope.get(Engine), scope.workspace, callerOf(scope), target);
  let toolbar = "";
  // Run control last: each view opened comes to the front
  for (const panel of [
    ...DEBUGGER_PANEL_NAMES.filter((p) => p !== "toolbar"),
    "toolbar" as const,
  ]) {
    const id = await openFor(scope, debugType(panel), (u) => debugIds.panel(u, target, panel), {
      ...target,
    });
    if (panel === "toolbar") toolbar = id;
  }
  return toolbar;
}

/** Runs a debugger action, its refusal shown in the view's `status` (and `context.problem`). */
async function guarded(object: View, act: () => Promise<unknown>) {
  try {
    await act();
    object.data.status = "";
  } catch (e) {
    object.data.status = e instanceof Error ? e.message : String(e);
  }
}

function panelType(panel: DebuggerPanel) {
  const fields = Object.keys(DEBUGGER_FIELDS[panel]);
  const actions = Object.values(DEBUGGER_ACTIONS[panel]) as string[];
  return viewType({
    type: debugType(panel),
    // its own run's acts only: an act on another run moves nothing it shows (#554)
    on: [ItsRunChanged],
    data: ["title", "labels", "context", ...fields, "status", "refused"],
    async load(object, scope) {
      const { workspace } = scope;
      const target = targetOf(object);
      const title = await scope.t(`debug.${panel}`, PANEL_TITLES[panel]);
      object.data.labels = { panel: title };
      object.data.title ??= title;
      object.data.status ??= "";
      const empty = { context: {}, ...Object.fromEntries(fields.map((field) => [field, null])) };
      await loadAs(object, scope, empty, async (member) => {
        const who = await onTarget(scope.get(Engine), workspace, member, target);
        const read = await scope.get(Engine).debugRead(who, target, panel);
        const name =
          "run" in target ? `${read.context.process} ${target.run}` : read.context.process;
        object.data.title = `${title} · ${name}`;
        // an action's refusal stays shown (a refusal to read is cleared once it reads again)
        const problem = object.data.refused ? "" : object.data.status;
        object.data.context = { ...read.context, ...(problem ? { problem } : {}) };
        const model = (read.models[panel] ?? {}) as Record<string, unknown>;
        for (const field of fields) object.data[field] = model[field] ?? null;
      });
      if (object.data.refused) object.data.context = { problem: object.data.status };
    },
    components: () => [{ id: "root", component: DEBUGGER_PANELS[panel].component }],
    actions: Object.fromEntries(
      actions.map((action) => [
        action,
        async ({ object, input, ctx: scope }) => {
          await guarded(object, async () => {
            const target = targetOf(object);
            const who = await onTarget(scope.get(Engine), scope.workspace, callerOf(scope), target);
            const { started } = await scope.get(Engine).debugAct(who, target, panel, action, input);
            // a Start or a Restart from here: the new run's debugger opens
            if (started) await openDebugger(scope, { run: started });
          });
        },
      ]),
    ),
  });
}

export const debuggerViews = [
  // the targets: every run and every definition the owner may debug
  viewType({
    type: TARGETS_TYPE,
    title: "Debugger",
    icon: "eye",
    on: [RunsChanged],
    data: ["labels", "processes", "runs", "status", "refused"],
    async load(object, scope) {
      object.data.labels = {
        processes: await scope.t("debug.definitions", "Definitions"),
        runs: await scope.t("runs.title", "Runs"),
        debug: await scope.t("debug.open", "Debug"),
      };
      object.data.status ??= "";
      await loadAs(object, scope, { processes: [], runs: [] }, async (member) => {
        const server = scope.get(Engine);
        // the definitions the member owns there (a definition's debugger is an owner's)
        object.data.processes = (await server.processes(member.who))
          .filter(({ name }) => member.at(processUri(name)) === "admin")
          .map(({ name, description }) => ({ name, description }));
        object.data.runs = visibleRuns(member, await server.runs(member.who)).map(
          ({ run, process, status, live }) => ({ run, process, status, live }),
        );
      });
    },
    components: () => [{ id: "root", component: TARGETS_COMPONENT }],
    actions: {
      async debug({ object, input, ctx: scope }) {
        await guarded(object, () => openDebugger(scope, targetFrom(input)));
      },
    },
  }),
  ...DEBUGGER_PANEL_NAMES.map((panel) => panelType(panel)),
];
