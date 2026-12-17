// The explorer's surfaces as view types (ADR fsm-process-engine-as-fragment, points 3 and 4): the
// library, the Start form, the runs and one run, each opened per principal, each its own panel.
// A view reads as the principal it was opened for (its params); an action acts as its caller.
// They keep the engine explorer's fields and actions. The library, the runs and the run are each
// one component of the client half (`EXPLORER_COMPONENTS`); the Start form is basic components,
// as the engine's is. Their texts come from the fragment's translations (`labels`).

import {
  type CommandScope,
  type Principal,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { act, bind, column, field, row, text } from "@statewalker/core.kernel/a2ui";
import type { View } from "@statewalker/core.kernel/views";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  EXPLORER_ACTIONS as A,
  EXPLORER_COMPONENTS as C,
  type Can,
  ID,
  LIBRARY_TYPE,
  type LibraryProcess,
  viewPrefixes as P,
  RUN_TYPE,
  RUNS_TYPE,
  type RunInfo,
  START_TYPE,
} from "./api.js";
import { openDebugger } from "./debugger.js";
import { grants, type Level, PARAMETERS } from "./engine.js";
import { serverOf } from "./link.js";
import type { Link } from "./server.js";

/** A user id as a part of a view id. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

export const viewIds = {
  library: (user: string) => `${P.library}${part(user)}`,
  start: (user: string, process: string) => `${P.start}${part(user)}-${part(process)}`,
  runs: (user: string) => `${P.runs}${part(user)}`,
  run: (user: string, run: string) => `${P.run}${part(user)}-${part(run)}`,
};

/** Who a view reads as: the principal it was opened for. Its level is the one it had then;
 * #787 reads it from the access list at each load. */
const ownerOf = (view: View): Principal => ({ user: view.params.user, level: view.params.level });

/** What the view's member may do on `run`, by the engine's policy for their level. */
const canOn = (view: View, run: RunInfo): Can => {
  const who = ownerOf(view);
  const can = (act: "run.answer" | "run.cancel" | "run.terminate" | "run.debug") =>
    grants(who.level as Level, act, who.user, run.owner.id);
  return {
    answer: can("run.answer"),
    cancel: can("run.cancel"),
    terminate: can("run.terminate"),
    debug: can("run.debug"),
  };
};

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** Opens one of this fragment's views for the caller of `scope`, and brings it to the front (a
 * view opened again too: a Start form chosen again, a run opened from the runs). */
export async function openFor(
  scope: CommandScope,
  type: string,
  id: (user: string) => string,
  params: Record<string, unknown> = {},
) {
  const who = scope.runtime.principal();
  const surfaceId = await scope.workspace
    .require(Views)
    .open({ id: id(who.user), type, params: { ...params, user: who.user, level: who.level } });
  scope.workspace.get(Workbench)?.focus(surfaceId);
  return surfaceId;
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
    data: ["title", "labels", "processes", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      object.data.title = t("library.title", "Processes");
      object.data.labels = {
        start: t("library.start", "Start"),
        empty: t("library.empty", "No process you may start"),
      };
      object.data.processes = await (await serverOf(f, workspace)).processes(ownerOf(object));
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: C.library }],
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
    data: ["title", "labels", "process", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const processes: LibraryProcess[] = await (await serverOf(f, workspace)).processes(
        ownerOf(object),
      );
      const process = processes.find((p) => p.name === object.params.process);
      if (!process) throw new RangeError(`No process ${object.params.process} to start`);
      const { name, hash, version, description, parameters, required } = process;
      object.data.process = { name, hash, version, description, parameters, required };
      object.data.title = t("start.title", "Start {process}", { process: name });
      object.data.labels = {
        start: t("start.start", "Start"),
        ...Object.fromEntries(
          parameters.map((p) => [
            p,
            required.includes(p) ? t("start.required", "{name} (required)", { name: p }) : p,
          ]),
        ),
      };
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
      text("title", bind("/title"), "h4"),
      text("description", bind("/process/description"), "caption"),
      ...parametersOf(object).map((p) =>
        field(draftId(p), bind(`/labels/${p}`), bind(`/${draftField(p)}`)),
      ),
      row("actions", ["start"]),
      ...act("start", bind("/labels/start"), A.start, {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async [A.start]({ object, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const params = Object.fromEntries(
            parametersOf(object).map((p) => [p, object.fields[draftField(p)]]),
          );
          const run = await (await serverOf(f, scope.workspace)).start(
            who,
            object.params.process,
            params,
          );
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run.run), { run: run.run });
          await refresh(scope.workspace, object.id);
        });
      },
    },
  }),
  viewType({
    type: RUNS_TYPE,
    data: ["title", "labels", "runs", "page", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      object.data.title = t("runs.title", "Runs");
      object.data.labels = {
        process: t("runs.process", "Process"),
        status: t("runs.status", "Status"),
        requests: t("runs.requests", "Open requests"),
        owner: t("runs.owner", "Started by"),
        open: t("runs.open", "Open run"),
        empty: t("runs.empty", "No runs yet"),
      };
      const runs = await (await serverOf(f, workspace)).runs(ownerOf(object));
      object.data.page = { total: runs.length };
      object.data.runs = runs;
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: C.runs }],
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
    data: [
      "title",
      "labels",
      "run",
      "instances",
      "requests",
      "charts",
      "can",
      "files",
      "uploads",
      "preview",
      "shown",
      "status",
    ],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const model = await (await serverOf(f, workspace)).run(ownerOf(object), object.params.run);
      object.data.title = `${model.run.process} ${model.run.run}`;
      object.data.labels = {
        states: t("run.states", "Active states"),
        requests: t("run.requests", "Requests"),
        approve: t("run.approve", "Approve"),
        reject: t("run.reject", "Reject"),
        submit: t("run.submit", "Submit"),
        reason: t("run.reason", "Reason"),
        decline: t("run.decline", "Decline"),
        cancel: t("run.cancel", "Cancel the run"),
        terminate: t("run.terminate", "Terminate the run"),
        confirm: t("run.confirm", "Terminate this run? It ends at once, wherever it is."),
        keep: t("run.keep", "Keep it running"),
        debug: t("run.debug", "Debug"),
        upload: t("run.upload", "Upload"),
        download: t("run.download", "Download files"),
        done: t("run.done", "done"),
        shown: t("run.shown", "Files"),
        open: t("run.open", "Open"),
      };
      object.data.run = model.run;
      object.data.instances = model.instances;
      object.data.requests = model.requests;
      object.data.charts = model.charts;
      object.data.shown = model.shown;
      // each instance's files (its data and its requests' inputs), to read or preview
      const who = ownerOf(object);
      object.data.files = Object.fromEntries(
        await Promise.all(
          model.instances.map(async (i) => [
            i.instance,
            await (await serverOf(f, workspace))
              .files(who, model.run.run, i.instance)
              .catch(() => []),
          ]),
        ),
      );
      // the files staged for each open files request, by `<instance>/<key>` (an answer names them)
      const open = new Set(model.requests.map((q) => stagedKey(q.instance, q.key)));
      object.data.uploads = Object.fromEntries(
        Object.entries((object.data.uploads ?? {}) as Record<string, unknown[]>).filter(([k]) =>
          open.has(k),
        ),
      );
      object.data.preview ??= null;
      object.data.can = canOn(object, model.run);
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: C.run }],
    actions: {
      async [A.cancel]({ object, scope }) {
        await guarded(object, async () => {
          await (await serverOf(f, scope.workspace)).cancel(
            scope.runtime.principal(),
            object.params.run,
          );
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.terminate]({ object, scope }) {
        await guarded(object, async () => {
          await (await serverOf(f, scope.workspace)).terminate(
            scope.runtime.principal(),
            object.params.run,
          );
          await refresh(scope.workspace, object.id);
        });
      },
      /** Opens the run's debugger (an owner's: the server refuses any other level). */
      async [A.debug]({ object, scope }) {
        await guarded(object, () => openDebugger(scope, { run: String(object.params.run) }));
      },
      /** Stages a file for a files request (`input`: its key, the file's name, type and bytes in
       * base64); the answer names the files staged. A file the request does not accept is
       * refused before anything is kept. */
      async [A.upload]({ object, input, scope }) {
        /** The first open request `key` of the run (an input naming no instance). */
        const requestOf = async (who: Principal, key: string) =>
          (await (await serverOf(f, scope.workspace)).run(who, object.params.run)).requests.find(
            (q) => q.key === key,
          );
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const key = String(input.key);
          const instance = typeof input.instance === "string" ? input.instance : undefined;
          const file = {
            name: String(input.name),
            type: String(input.type ?? ""),
            data: String(input.data ?? ""),
          };
          const staged = await (await serverOf(f, scope.workspace)).upload(
            who,
            object.params.run,
            key,
            file,
            instance,
          );
          // kept under the instance whose request it was staged for (the server found it)
          const at = stagedKey(instance ?? (await requestOf(who, key))?.instance ?? "root", key);
          const uploads = (object.data.uploads ?? {}) as Record<string, unknown[]>;
          object.data.uploads = { ...uploads, [at]: [...(uploads[at] ?? []), staged] };
        });
      },
      /** Reads an instance's file into the view's preview (`input`: the instance, the path, and
       * `at`, a history entry's stamp, for the file as it was then). */
      async [A.read]({ object, input, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const instance = String(input.instance ?? "root");
          const path = String(input.path);
          // at a history entry (`at`, a stamp), as it was then; now without
          const at = typeof input.at === "string" ? input.at : undefined;
          const text = await (await serverOf(f, scope.workspace)).readFile(
            who,
            object.params.run,
            instance,
            path,
            at,
          );
          object.data.preview = { instance, path, text: text ?? null, ...(at ? { at } : {}) };
        });
      },
      async [A.answer]({ object, input, scope }) {
        const requestOf = async (who: Principal, key: string) =>
          (await (await serverOf(f, scope.workspace)).run(who, object.params.run)).requests.find(
            (q) => q.key === key,
          );
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const key = String(input.key);
          const instance = typeof input.instance === "string" ? input.instance : undefined;
          // a files request answered without a value: the files staged for it
          const at = stagedKey(instance ?? (await requestOf(who, key))?.instance ?? "root", key);
          const staged = ((object.data.uploads ?? {}) as Record<string, unknown[]>)[at];
          const value = input.value === undefined && staged ? { files: staged } : input.value;
          await (await serverOf(f, scope.workspace)).answer(
            who,
            object.params.run,
            key,
            value,
            instance,
          );
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.decline]({ object, input, scope }) {
        await guarded(object, async () => {
          const who = scope.runtime.principal();
          const reason = String(input.reason ?? "");
          const instance = typeof input.instance === "string" ? input.instance : undefined;
          await (await serverOf(f, scope.workspace)).decline(
            who,
            object.params.run,
            String(input.key),
            reason,
            instance,
          );
          await refresh(scope.workspace, object.id);
        });
      },
    },
  }),
];

/** Where the run view keeps the files staged for a request: by its instance and key. */
const stagedKey = (instance: string, key: string) => `${instance}/${key}`;

const draftField = (parameter: string) => `draft/${parameter}`;
const draftId = (parameter: string) => `draft.${part(parameter)}`;
const parametersOf = (object: View): string[] => object.data.process?.parameters ?? [];
