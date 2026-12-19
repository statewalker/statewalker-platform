// The explorer's surfaces as view types (ADR fsm-process-engine-as-fragment, points 3 and 4): the
// library, the Start form, the runs and one run, each opened per principal, each its own panel.
// A view reads as the member it was opened for (`params.user`) at their level now, from the app
// runtime's access list and its path rules (members.ts, statewalker/statewalker-root#787); an
// action acts as its caller.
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
import type { ActionContext, View } from "@statewalker/core.kernel/views";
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
  processUri,
  REQUEST_COMPONENT,
  REQUEST_TYPE,
  RUN_TYPE,
  RUNS_TYPE,
  type RunInfo,
  runUri,
  START_TYPE,
} from "./api.js";
import { openRunDebugger } from "./debug-view.js";
import { addressedTo, grants, type Level, PARAMETERS } from "./engine.js";
import { runsChanged } from "./jobs.js";
import { serverOf } from "./link.js";
import { at, callerOf, type Member, memberOf, onRun, toStart, visibleRuns } from "./members.js";
import { requestsChanged } from "./requests.js";
import type { Link } from "./server.js";

/** A user id as a part of a view id. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

export const viewIds = {
  library: (user: string) => `${P.library}${part(user)}`,
  start: (user: string, process: string) => `${P.start}${part(user)}-${part(process)}`,
  runs: (user: string) => `${P.runs}${part(user)}`,
  run: (user: string, run: string) => `${P.run}${part(user)}-${part(run)}`,
  request: (user: string, run: string, instance: string, key: string) =>
    `${P.request}${part(user)}-${part(run)}-${part(instance)}-${part(key)}`,
};

/** A request as a view's params name it: its run, its key and its instance. */
export type RequestRef = { run: string; key: string; instance: string };

/** Opens the request `ref` as a view of the caller's (#788): theirs when they see it (the run's
 * owner, or an admin); refused as missing for anyone else, or once it is answered. */
export async function openRequest(
  f: Link,
  scope: CommandScope,
  ref: { run: string; key: string; instance?: string },
) {
  const who = await onRun(f, scope.workspace, callerOf(scope), ref.run);
  const model = await (await serverOf(f, scope.workspace)).run(who, ref.run);
  const request = model.requests.find(
    (q) => q.key === ref.key && (ref.instance === undefined || q.instance === ref.instance),
  );
  if (!request) throw new RangeError(`No request ${ref.key}`);
  const params: RequestRef = { run: ref.run, key: request.key, instance: request.instance };
  return openFor(
    scope,
    REQUEST_TYPE,
    (u) => viewIds.request(u, params.run, params.instance, params.key),
    params,
  );
}

/** What `member` may do on `run`, by the engine's policy for their level there. */
const canOn = (member: Member, run: RunInfo): Can => {
  const who = at(member, runUri(run.process, run.run));
  const can = (act: "run.answer" | "run.cancel" | "run.terminate" | "run.debug") =>
    !!who && grants(who.level as Level, act, who.user, run.owner.id);
  return {
    answer: can("run.answer"),
    cancel: can("run.cancel"),
    terminate: can("run.terminate"),
    debug: can("run.debug"),
  };
};

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** The processes `member` may start: those the server half lists for their level, but where a
 * rule leaves them less than `write` on the process. */
export const startable = (member: Member, processes: LibraryProcess[]) =>
  processes.filter((p) => {
    const level = member.at(processUri(p.name));
    return level === "write" || level === "admin";
  });

/** Loads a view as its member now (`read`). Where they may not read it any more (no longer a
 * member, a rule hides it, their level refuses it) its data becomes `empty` and the refusal its
 * status: a failing load would keep showing what it read before. */
export async function loadAs(
  object: View,
  scope: CommandScope,
  empty: Record<string, unknown>,
  read: (member: Member) => Promise<void>,
) {
  try {
    await read(memberOf(object, scope));
    if (object.data.refused) object.data.status = "";
    object.data.refused = false;
  } catch (e) {
    Object.assign(object.data, empty);
    object.data.status = e instanceof Error ? e.message : String(e);
    object.data.refused = true;
  }
}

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
    .open({ id: id(who.user), type, params: { ...params, user: who.user } });
  scope.workspace.get(Workbench)?.focus(surfaceId);
  return surfaceId;
}

/** After a run changed: every open view of this fragment but `except` reads again (an action's
 * own view reloads by itself after the action), the runtime's job index hears what moved
 * (jobs.ts), and the open requests' views and notifications follow (requests.ts). */
export async function refresh(workspace: Workspace, except?: string) {
  void runsChanged(workspace);
  void requestsChanged(workspace);
  const views = workspace.require(Views);
  for (const id of await views.list())
    if (id.startsWith("fsm-") && id !== except)
      views.reload(id).catch(() => {
        // a view closed meanwhile
      });
}

/** Runs `act` and shows a refusal in the view's status instead of failing the action; whether
 * it did its work. */
const guarded = async (object: View, act: () => Promise<unknown>) => {
  try {
    await act();
    object.data.status = "";
    return true;
  } catch (e) {
    object.data.status = e instanceof Error ? e.message : String(e);
    return false;
  }
};

/** The labels of a request's form, on the run's view and on the request's own. */
const requestLabels = (t: Awaited<ReturnType<typeof textsOf>>) => ({
  approve: t("run.approve", "Approve"),
  reject: t("run.reject", "Reject"),
  submit: t("run.submit", "Submit"),
  reason: t("run.reason", "Reason"),
  decline: t("run.decline", "Decline"),
  upload: t("run.upload", "Upload"),
  done: t("run.done", "done"),
});

/** The open request `key` of the view's run as `who` sees it (of `instance`, when named). */
const requestOf = async (
  f: Link,
  scope: CommandScope,
  object: View,
  who: Principal,
  key: string,
  instance?: string,
) =>
  (await (await serverOf(f, scope.workspace)).run(who, object.params.run)).requests.find(
    (q) => q.key === key && (instance === undefined || q.instance === instance),
  );

/** Stages a file for a files request (`input`: its key, the file's name, type and bytes in
 * base64); the answer names the files staged. A file the request does not accept is refused
 * before anything is kept. The run's view and a request's own share it. */
const upload =
  (f: Link) =>
  ({ object, input, scope }: ActionContext) =>
    guarded(object, async () => {
      const who = await onRun(f, scope.workspace, callerOf(scope), String(object.params.run));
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
      const at = stagedKey(
        instance ?? (await requestOf(f, scope, object, who, key))?.instance ?? "root",
        key,
      );
      const uploads = (object.data.uploads ?? {}) as Record<string, unknown[]>;
      object.data.uploads = { ...uploads, [at]: [...(uploads[at] ?? []), staged] };
    });

/** Answers a request (`input`: its key, instance and value; a files request without a value
 * answers with the files staged for it). */
const answer =
  (f: Link) =>
  ({ object, input, scope }: ActionContext) =>
    guarded(object, async () => {
      const who = await onRun(f, scope.workspace, callerOf(scope), String(object.params.run));
      const key = String(input.key);
      const instance = typeof input.instance === "string" ? input.instance : undefined;
      // a files request answered without a value: the files staged for it
      const at = stagedKey(
        instance ?? (await requestOf(f, scope, object, who, key))?.instance ?? "root",
        key,
      );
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

/** Declines a request with a reason (`input`: its key, instance and reason). */
const decline =
  (f: Link) =>
  ({ object, input, scope }: ActionContext) =>
    guarded(object, async () => {
      const who = await onRun(f, scope.workspace, callerOf(scope), String(object.params.run));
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

/** A request view's action: on its own request (its params), whatever the input names. */
const onItsRequest = (context: ActionContext): ActionContext => ({
  ...context,
  input: {
    ...context.input,
    key: context.object.params.key,
    instance: context.object.params.instance,
  },
});

/** Closes a request's view once its request is answered or declined: nothing is left there. */
const closeAnswered = (scope: CommandScope, id: string) => scope.workspace.require(Views).close(id);

export const views = (f: Link) => [
  viewType({
    type: LIBRARY_TYPE,
    data: ["title", "labels", "processes", "status", "refused"],
    async load(object, scope) {
      const t = await textsOf(scope.workspace);
      object.data.title = t("library.title", "Processes");
      object.data.labels = {
        start: t("library.start", "Start"),
        empty: t("library.empty", "No process you may start"),
      };
      object.data.status ??= "";
      await loadAs(object, scope, { processes: [] }, async (member) => {
        const server = await serverOf(f, scope.workspace);
        object.data.processes = startable(member, await server.processes(member.who));
      });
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
    data: ["title", "labels", "process", "status", "refused"],
    async load(object, scope) {
      const t = await textsOf(scope.workspace);
      object.data.title = t("start.title", "Start {process}", { process: object.params.process });
      object.data.labels = { start: t("start.start", "Start") };
      object.data.status ??= "";
      await loadAs(object, scope, { process: null }, async (member) => {
        const processes: LibraryProcess[] = startable(
          member,
          await (await serverOf(f, scope.workspace)).processes(member.who),
        );
        const process = processes.find((p) => p.name === object.params.process);
        if (!process) throw new RangeError(`No process ${object.params.process} to start`);
        const { name, hash, version, description, parameters, required } = process;
        object.data.process = { name, hash, version, description, parameters, required };
        object.data.labels = {
          start: t("start.start", "Start"),
          ...Object.fromEntries(
            parameters.map((p) => [
              p,
              required.includes(p) ? t("start.required", "{name} (required)", { name: p }) : p,
            ]),
          ),
        };
        for (const p of parameters) object.fields[draftField(p)] ??= "";
      });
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
          const who = toStart(callerOf(scope), object.params.process);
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
    data: ["title", "labels", "runs", "page", "status", "refused"],
    async load(object, scope) {
      const t = await textsOf(scope.workspace);
      object.data.title = t("runs.title", "Runs");
      object.data.labels = {
        process: t("runs.process", "Process"),
        status: t("runs.status", "Status"),
        requests: t("runs.requests", "Open requests"),
        owner: t("runs.owner", "Started by"),
        open: t("runs.open", "Open run"),
        empty: t("runs.empty", "No runs yet"),
      };
      object.data.status ??= "";
      await loadAs(object, scope, { runs: [], page: { total: 0 } }, async (member) => {
        const runs = visibleRuns(
          member,
          await (await serverOf(f, scope.workspace)).runs(member.who),
        );
        object.data.page = { total: runs.length };
        object.data.runs = runs;
      });
    },
    components: () => [{ id: "root", component: C.runs }],
    actions: {
      async [A.open]({ object, input, scope }) {
        await guarded(object, async () => {
          await onRun(f, scope.workspace, callerOf(scope), String(input.run));
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, input.run), { run: input.run });
        });
      },
      /** Opens a run's request as a view of the caller's. */
      async [A.request]({ object, input, scope }) {
        await guarded(object, () =>
          openRequest(f, scope, {
            run: String(input.run),
            key: String(input.key),
            ...(typeof input.instance === "string" ? { instance: input.instance } : {}),
          }),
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
      "refused",
    ],
    async load(object, scope) {
      const { workspace } = scope;
      const t = await textsOf(workspace);
      object.data.status ??= "";
      object.data.labels = {
        states: t("run.states", "Active states"),
        requests: t("run.requests", "Requests"),
        ...requestLabels(t),
        request: t("run.request", "Open the request"),
        cancel: t("run.cancel", "Cancel the run"),
        terminate: t("run.terminate", "Terminate the run"),
        confirm: t("run.confirm", "Terminate this run? It ends at once, wherever it is."),
        keep: t("run.keep", "Keep it running"),
        debug: t("run.debug", "Debug"),
        download: t("run.download", "Download files"),
        shown: t("run.shown", "Files"),
        open: t("run.open", "Open"),
      };
      const empty = {
        run: null,
        instances: [],
        requests: [],
        charts: {},
        shown: [],
        files: {},
        uploads: {},
        preview: null,
        can: { answer: false, cancel: false, terminate: false, debug: false },
      };
      await loadAs(object, scope, empty, async (member) => {
        const who = await onRun(f, workspace, member, String(object.params.run));
        const model = await (await serverOf(f, workspace)).run(who, object.params.run);
        object.data.title = `${model.run.process} ${model.run.run}`;
        object.data.run = model.run;
        object.data.instances = model.instances;
        object.data.requests = model.requests;
        object.data.charts = model.charts;
        object.data.shown = model.shown;
        // each instance's files (its data and its requests' inputs), to read or preview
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
        object.data.can = canOn(member, model.run);
      });
    },
    components: () => [{ id: "root", component: C.run }],
    actions: {
      async [A.cancel]({ object, scope }) {
        await guarded(object, async () => {
          await (await serverOf(f, scope.workspace)).cancel(
            await onRun(f, scope.workspace, callerOf(scope), String(object.params.run)),
            object.params.run,
          );
          await refresh(scope.workspace, object.id);
        });
      },
      async [A.terminate]({ object, scope }) {
        await guarded(object, async () => {
          await (await serverOf(f, scope.workspace)).terminate(
            await onRun(f, scope.workspace, callerOf(scope), String(object.params.run)),
            object.params.run,
          );
          await refresh(scope.workspace, object.id);
        });
      },
      /** Opens the run's debugger (debug-view.ts, #483; an owner's: the server refuses any other
       * level). */
      async [A.debug]({ object, scope }) {
        await guarded(object, () => openRunDebugger(f, scope, String(object.params.run)));
      },
      [A.upload]: async (context) => void (await upload(f)(context)),
      /** Reads an instance's file into the view's preview (`input`: the instance, the path, and
       * `at`, a history entry's stamp, for the file as it was then). */
      async [A.read]({ object, input, scope }) {
        await guarded(object, async () => {
          const who = await onRun(f, scope.workspace, callerOf(scope), String(object.params.run));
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
      [A.answer]: async (context) => void (await answer(f)(context)),
      [A.decline]: async (context) => void (await decline(f)(context)),
      /** Opens one of the run's requests as a view of the caller's. */
      async [A.request]({ object, input, scope }) {
        await guarded(object, () =>
          openRequest(f, scope, {
            run: String(object.params.run),
            key: String(input.key),
            ...(typeof input.instance === "string" ? { instance: input.instance } : {}),
          }),
        );
      },
    },
  }),
  viewType({
    type: REQUEST_TYPE,
    data: ["title", "labels", "run", "request", "can", "uploads", "status", "refused"],
    async load(object, scope) {
      const { workspace } = scope;
      const t = await textsOf(workspace);
      const { run, key, instance } = object.params as RequestRef;
      object.data.status ??= "";
      object.data.title = t("request.title", "{process} {run}: {key}", { process: "", run, key });
      object.data.labels = {
        ...requestLabels(t),
        open: t("request.open", "Open the run"),
        closed: t("request.closed", "This request is no longer open."),
      };
      await loadAs(
        object,
        scope,
        { run: null, request: null, can: { answer: false }, uploads: {} },
        async (member) => {
          const who = await onRun(f, workspace, member, run);
          const model = await (await serverOf(f, workspace)).run(who, run);
          // the request is its run owner's, or an admin's, to see (#788)
          if (!addressedTo(who, model.run.owner.id)) throw new RangeError(`No request ${key}`);
          const request =
            model.requests.find((q) => q.key === key && q.instance === instance) ?? null;
          object.data.title = t("request.title", "{process} {run}: {key}", {
            process: model.run.process,
            run,
            key,
          });
          object.data.run = model.run;
          object.data.request = request;
          object.data.can = { answer: !!request && canOn(member, model.run).answer };
          const at = stagedKey(instance, key);
          const staged = ((object.data.uploads ?? {}) as Record<string, unknown[]>)[at];
          object.data.uploads = request && staged ? { [at]: staged } : {};
        },
      );
    },
    components: () => [{ id: "root", component: REQUEST_COMPONENT }],
    actions: {
      [A.upload]: async (context) => void (await upload(f)(onItsRequest(context))),
      async [A.answer](context) {
        if (await answer(f)(onItsRequest(context))) closeAnswered(context.scope, context.object.id);
      },
      async [A.decline](context) {
        if (await decline(f)(onItsRequest(context)))
          closeAnswered(context.scope, context.object.id);
      },
      /** Opens the request's run, for the caller. */
      async [A.open]({ object, scope }) {
        await guarded(object, async () => {
          const run = String(object.params.run);
          await onRun(f, scope.workspace, callerOf(scope), run);
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run });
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
