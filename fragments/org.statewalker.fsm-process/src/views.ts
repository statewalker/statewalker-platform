// The explorer's surfaces as view types (ADR fsm-process-engine-as-fragment, points 3 and 4): the
// library, the Start form, the runs and one run, each opened per principal, each its own panel.
// A view reads as the principal it was opened for (its params); an action acts as its caller.
// They keep the engine explorer's fields and actions; their components are the basic catalog's
// until the client half draws the engine's own (`EXPLORER_COMPONENTS`, #785).

import {
  type CommandScope,
  type Principal,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { act, bind, column, divider, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import type { View } from "@statewalker/core.kernel/views";
import {
  EXPLORER_ACTIONS as A,
  LIBRARY_TYPE,
  type LibraryProcess,
  RUN_TYPE,
  RUNS_TYPE,
  START_TYPE,
} from "./api.js";
import { PARAMETERS } from "./engine.js";
import type { Link } from "./server.js";

/** A user id as a part of a view id. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

export const viewIds = {
  library: (user: string) => `fsm-processes-${part(user)}`,
  start: (user: string, process: string) => `fsm-start-${part(user)}-${part(process)}`,
  runs: (user: string) => `fsm-runs-${part(user)}`,
  run: (user: string, run: string) => `fsm-run-${part(user)}-${part(run)}`,
};

/** Who a view reads as: the principal it was opened for. Its level is the one it had then;
 * #787 reads it from the access list at each load. */
const ownerOf = (view: View): Principal => ({ user: view.params.user, level: view.params.level });

/** Opens one of this fragment's views for the caller of `scope`. */
export async function openFor(
  scope: CommandScope,
  type: string,
  id: (user: string) => string,
  params: Record<string, unknown> = {},
) {
  const who = scope.runtime.principal();
  return scope.workspace
    .require(Views)
    .open({ id: id(who.user), type, params: { ...params, user: who.user, level: who.level } });
}

/** After a run changed: every open view of this fragment but `except` reads again (an action's
 * own view reloads by itself after the action). */
export async function refresh(workspace: Workspace, except?: string) {
  const views = workspace.require(Views);
  for (const id of await views.list())
    if (id.startsWith("fsm-") && id !== except)
      views.reload(id).catch(() => {
        // a view closed meanwhile
      });
}

/** Runs `act` and shows a refusal in the view's status instead of failing the action. */
const guarded = async (object: View, act: () => Promise<unknown>) => {
  try {
    await act();
    object.data.status = "";
  } catch (e) {
    object.data.status = e instanceof Error ? e.message : String(e);
  }
};

export const views = (f: Link) => [
  viewType({
    type: LIBRARY_TYPE,
    data: ["processes", "status"],
    async load(object) {
      object.data.processes = await f.server.processes(ownerOf(object));
      object.data.status ??= "";
    },
    components: () => [
      column("root", ["title", "status", "processes"]),
      text("title", "Processes", "h4"),
      text("status", bind("/status"), "caption"),
      list("processes", "process", "/processes"),
      row("process", ["process.name", "process.description", "process.choose"]),
      text("process.name", bind("name")),
      text("process.description", bind("description"), "caption"),
      ...act("process.choose", "Start…", A.choose, { process: bind("name") }),
    ],
    actions: {
      async [A.choose]({ object, input, scope }) {
        await guarded(object, () =>
          openFor(scope, START_TYPE, (u) => viewIds.start(u, input.process), {
            process: input.process,
          }),
        );
      },
    },
  }),
  viewType({
    type: START_TYPE,
    // each parameter's draft at /draft/<name>, as the engine's Start form has it
    fields: PARAMETERS.map(draftField),
    data: ["process", "status"],
    async load(object) {
      const processes: LibraryProcess[] = await f.server.processes(ownerOf(object));
      const process = processes.find((p) => p.name === object.params.process);
      if (!process) throw new RangeError(`No process ${object.params.process} to start`);
      const { name, hash, version, description, parameters, required } = process;
      object.data.process = { name, hash, version, description, parameters, required };
      object.data.status ??= "";
      for (const p of parameters) object.fields[draftField(p)] ??= "";
    },
    components: (object) => [
      column("root", [
        "title",
        "description",
        ...parametersOf(object).map(draftId),
        "actions",
        "status",
      ]),
      text("title", bind("/process/name"), "h4"),
      text("description", bind("/process/description"), "caption"),
      ...parametersOf(object).map((p) => field(draftId(p), p, bind(`/${draftField(p)}`))),
      row("actions", ["start"]),
      ...act("start", "Start", A.start, {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async [A.start]({ object, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const params = Object.fromEntries(
            parametersOf(object).map((p) => [p, object.fields[draftField(p)]]),
          );
          const run = await f.server.start(who, object.params.process, params);
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run.run), { run: run.run });
          await refresh(scope.workspace, object.id);
        });
      },
    },
  }),
  viewType({
    type: RUNS_TYPE,
    data: ["runs", "page", "status"],
    async load(object) {
      const runs = await f.server.runs(ownerOf(object));
      object.data.page = { total: runs.length };
      object.data.runs = runs;
      object.data.status ??= "";
    },
    components: () => [
      column("root", ["title", "status", "runs"]),
      text("title", "Runs", "h4"),
      text("status", bind("/status"), "caption"),
      list("runs", "entry", "/runs"),
      row("entry", ["entry.process", "entry.status", "entry.open"]),
      text("entry.process", bind("process")),
      text("entry.status", bind("status"), "caption"),
      ...act("entry.open", "Open", A.open, { run: bind("run") }),
    ],
    actions: {
      async [A.open]({ object, input, scope }) {
        await guarded(object, () =>
          openFor(scope, RUN_TYPE, (u) => viewIds.run(u, input.run), { run: input.run }),
        );
      },
    },
  }),
  viewType({
    type: RUN_TYPE,
    data: ["run", "instances", "requests", "charts", "status"],
    async load(object) {
      const model = await f.server.run(ownerOf(object), object.params.run);
      object.data.run = model.run;
      object.data.instances = model.instances;
      object.data.requests = model.requests;
      object.data.charts = {};
      object.data.status ??= "";
    },
    components: () => [
      column("root", ["title", "state", "requests.title", "requests", "divider", "actions"]),
      text("title", bind("/run/process"), "h4"),
      text("state", bind("/run/status"), "caption"),
      text("requests.title", "Open requests", "h5"),
      list("requests", "request", "/requests"),
      text("request", bind("message")),
      divider("divider"),
      row("actions", ["cancel", "terminate"]),
      ...act("cancel", "Cancel", A.cancel, { run: bind("/run/run") }),
      ...act("terminate", "Terminate", A.terminate, { run: bind("/run/run") }, "borderless"),
    ],
    actions: {
      async [A.cancel]({ object, scope }) {
        await guarded(object, async () => {
          await f.server.cancel(scope.runtime.principal(), object.params.run);
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.terminate]({ object, scope }) {
        await guarded(object, async () => {
          await f.server.terminate(scope.runtime.principal(), object.params.run);
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.answer]({ object, input, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          await f.server.answer(who, object.params.run, String(input.key), input.value);
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.decline]({ object, input, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const reason = String(input.reason ?? "");
          await f.server.decline(who, object.params.run, String(input.key), reason);
          await refresh(scope.workspace, object.id);
        });
      },
    },
  }),
];

const draftField = (parameter: string) => `draft/${parameter}`;
const draftId = (parameter: string) => `draft.${part(parameter)}`;
const parametersOf = (object: View): string[] => object.data.process?.parameters ?? [];
