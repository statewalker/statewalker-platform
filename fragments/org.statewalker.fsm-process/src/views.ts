// The explorer's surfaces as view types (ADR fsm-process-engine-as-fragment, points 3 and 4): the
// library, the Start form, the runs and one run, each opened per principal, each its own panel.
// A view reads as the member it was opened for (`params.user`) at their level now, from the app
// runtime's access list and its path rules (members.ts, statewalker/statewalker-root#787); an
// action acts as its caller.
// They keep the engine explorer's fields and actions. The library, the runs and the run are each
// one component of the client half (`EXPLORER_COMPONENTS`); the Start form is basic components,
// as the engine's is. Their texts come from the fragment's translations (`labels`).

import { type Ctx, type Principal, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, row, text } from "@statewalker/core.sdk/a2ui";
import type { ActionContext, View } from "@statewalker/core.sdk/views";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  EXPLORER_ACTIONS as A,
  EXPLORER_COMPONENTS as C,
  type Can,
  Engine,
  LIBRARY_TYPE,
  type LibraryProcess,
  viewPrefixes as P,
  type ParameterProperty,
  processUri,
  REQUEST_COMPONENT,
  REQUEST_TYPE,
  RUN_TYPE,
  RUNS_TYPE,
  type RunInfo,
  RunsChanged,
  runUri,
  START_TYPE,
} from "./api.js";
import { openRunDebugger } from "./debug-view.js";
import { fieldLabel, peopleIn } from "./field-names.js";
import { addressedTo, grants, type Level } from "./grants.js";
import { PARAMETERS } from "./library/parameters.js";
import { at, callerOf, type Member, memberOf, onRun, toStart, visibleRuns } from "./members.js";
import { peopleOf, unknownPerson } from "./people.js";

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

/** What a view's action gets: its context, and its `Ctx` (adapters as the connection's caller). */
type Action = ActionContext & { ctx: Ctx };

/** A request as a view's params name it: its run, its key and its instance. */
export type RequestRef = { run: string; key: string; instance: string };

/** Opens the request `ref` as a view of the caller's (#788): theirs when they see it (the run's
 * addressee, or an admin); refused as missing for anyone else, or once it is answered. */
export async function openRequest(
  scope: Ctx,
  ref: { run: string; key: string; instance?: string },
) {
  const who = await onRun(scope.get(Engine), scope.workspace, callerOf(scope), ref.run);
  const model = await scope.get(Engine).run(who, ref.run);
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

/** What `member` may do on `run`, by the engine's policy for their level there; `asked`: one of
 * its open requests is theirs. */
const canOn = (member: Member, run: RunInfo, asked = false): Can => {
  const who = at(member, runUri(run.process, run.run));
  const can = (act: "run.answer" | "run.cancel" | "run.terminate" | "run.debug") =>
    !!who && grants(who.level as Level, act, who.user, run.owner.id, asked);
  return {
    answer: can("run.answer"),
    cancel: can("run.cancel"),
    terminate: can("run.terminate"),
    debug: can("run.debug"),
  };
};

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
  scope: Ctx,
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
  scope: Ctx,
  type: string,
  id: (user: string) => string,
  params: Record<string, unknown> = {},
) {
  const who = scope.runtime.principal();
  const surfaceId = await scope
    .get(Views)
    .open({ id: id(who.user), type, params: { ...params, user: who.user } });
  if (scope.workspace.registry.has(Workbench.id)) scope.get(Workbench).focus(surfaceId);
  return surfaceId;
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
const requestLabels = async (scope: Ctx) => ({
  approve: await scope.t("run.approve", "Approve"),
  reject: await scope.t("run.reject", "Reject"),
  submit: await scope.t("run.submit", "Submit"),
  reason: await scope.t("run.reason", "Reason"),
  decline: await scope.t("run.decline", "Decline"),
  upload: await scope.t("run.upload", "Upload"),
  done: await scope.t("run.done", "done"),
  required: await scope.t("start.required", "{name} (required)"),
  missing: await scope.t("request.missing", "Fill this in first."),
});

/** The open request `key` of the view's run as `who` sees it (of `instance`, when named). */
const requestOf = async (
  scope: Ctx,
  object: View,
  who: Principal,
  key: string,
  instance?: string,
) =>
  (await scope.get(Engine).run(who, object.params.run)).requests.find(
    (q) => q.key === key && (instance === undefined || q.instance === instance),
  );

/** Stages a file for a files request (`input`: its key, the file's name, type and bytes in
 * base64); the answer names the files staged. A file the request does not accept is refused
 * before anything is kept. The run's view and a request's own share it. */
const upload = ({ object, input, ctx: scope }: Action) =>
  guarded(object, async () => {
    const who = await onRun(
      scope.get(Engine),
      scope.workspace,
      callerOf(scope),
      String(object.params.run),
    );
    const key = String(input.key);
    const instance = typeof input.instance === "string" ? input.instance : undefined;
    const file = {
      name: String(input.name),
      type: String(input.type ?? ""),
      data: String(input.data ?? ""),
    };
    const staged = await scope.get(Engine).upload(who, object.params.run, key, file, instance);
    // kept under the instance whose request it was staged for (the server found it)
    const at = stagedKey(
      instance ?? (await requestOf(scope, object, who, key))?.instance ?? "root",
      key,
    );
    const uploads = (object.data.uploads ?? {}) as Record<string, unknown[]>;
    object.data.uploads = { ...uploads, [at]: [...(uploads[at] ?? []), staged] };
  });

/** Answers a request (`input`: its key, instance and value; a files request without a value
 * answers with the files staged for it). */
const answer = ({ object, input, ctx: scope }: Action) =>
  guarded(object, async () => {
    const who = await onRun(
      scope.get(Engine),
      scope.workspace,
      callerOf(scope),
      String(object.params.run),
    );
    const key = String(input.key);
    const instance = typeof input.instance === "string" ? input.instance : undefined;
    // a files request answered without a value: the files staged for it
    const at = stagedKey(
      instance ?? (await requestOf(scope, object, who, key))?.instance ?? "root",
      key,
    );
    const staged = ((object.data.uploads ?? {}) as Record<string, unknown[]>)[at];
    const value = input.value === undefined && staged ? { files: staged } : input.value;
    const unknown =
      value &&
      typeof value === "object" &&
      unknownPerson(scope.workspace, value as object as Record<string, unknown>);
    if (unknown) throw new RangeError(unknown);
    await scope.get(Engine).answer(who, object.params.run, key, value, instance);
  });

/** Declines a request with a reason (`input`: its key, instance and reason). */
const decline = ({ object, input, ctx: scope }: Action) =>
  guarded(object, async () => {
    const who = await onRun(
      scope.get(Engine),
      scope.workspace,
      callerOf(scope),
      String(object.params.run),
    );
    const reason = String(input.reason ?? "");
    const instance = typeof input.instance === "string" ? input.instance : undefined;
    await scope.get(Engine).decline(who, object.params.run, String(input.key), reason, instance);
  });

/** A request view's action: on its own request (its params), whatever the input names. */
const onItsRequest = (context: Action): Action => ({
  ...context,
  input: {
    ...context.input,
    key: context.object.params.key,
    instance: context.object.params.instance,
  },
});

/** Where the run view keeps the files staged for a request: by its instance and key. */
const stagedKey = (instance: string, key: string) => `${instance}/${key}`;

/** Whether the engine reads a parameter's draft as JSON: one whose schema names no single kind of
 * value, as a list, an object, or a choice that names no kind. */
const isJson = ({ type }: ParameterProperty) =>
  !["string", "number", "integer", "boolean"].includes(type as string);
/** A parameter's value as its draft has it. */
const drafted = (property: ParameterProperty, value: unknown) =>
  isJson(property) ? JSON.stringify(value) : String(value);

/** One parameter of the Start form, by its property in the process's schema: a checkbox for a yes
 * or no, a choice of the values named, a choice of members for a person (people.ts), a number, longer text for a value that is JSON, or text. */
function parameterField(
  name: string,
  property: ParameterProperty = {},
  people: string[] = [],
): ReturnType<typeof field> {
  const id = draftId(name);
  const label = bind(`/labels/${name}`);
  const value = bind(`/${draftField(name)}`);
  const whom = peopleIn(name);
  if (whom && people.length)
    return {
      id,
      component: "ChoicePicker",
      label,
      variant: whom === "one" ? "mutuallyExclusive" : "multipleSelection",
      options: people.map((user) => ({ label: user, value: user })),
      value,
    };
  if (property.enum)
    return {
      id,
      component: "ChoicePicker",
      label,
      variant: "mutuallyExclusive",
      options: property.enum.map((v) => ({ label: String(v), value: drafted(property, v) })),
      value,
    };
  if (property.type === "boolean") return { id, component: "CheckBox", label, value };
  if (property.type === "number" || property.type === "integer")
    return field(id, label, value, "number");
  const long = property.type === "object" || property.type === "array";
  return field(id, label, value, long ? "longText" : "shortText");
}

const draftField = (parameter: string) => `draft/${parameter}`;
const draftId = (parameter: string) => `draft.${part(parameter)}`;
const parametersOf = (object: View): string[] => object.data.process?.parameters ?? [];

/** What who answers a request reads, by what they did: an approval is told in the words of its button. */
const SENT = {
  answered: "Your answer was sent: {message}",
  approved: "You approved: {message}",
  rejected: "You rejected: {message}",
  declined: "You declined: {message}",
};

/** Closes a request's view once its request is answered or declined (nothing is left there), and
 * tells who did it what was sent. `act`: the answer, or the decline. */
async function closeAnswered(context: Action, act: typeof answer, declined?: "declined") {
  const { ctx: scope, object, input } = context;
  const { kind, message = "" } = (object.data.request ?? {}) as { kind?: string; message?: string };
  if (!(await act(onItsRequest(context)))) return;
  await scope.get(Views).close(object.id);
  const sent =
    declined ?? (kind !== "approval" ? "answered" : input.value === true ? "approved" : "rejected");
  const { user } = callerOf(scope).who;
  scope.workspace
    .get(Workbench)
    ?.notify("success", await scope.t(`request.sent.${sent}`, SENT[sent], { message }), { user });
}

export const views = [
  viewType({
    type: LIBRARY_TYPE,
    title: "Processes",
    icon: "workflow",
    on: [RunsChanged],
    data: ["labels", "processes", "status", "refused"],
    async load(object, scope) {
      object.data.labels = {
        start: await scope.t("library.start", "Start"),
        empty: await scope.t("library.empty", "No process you may start"),
      };
      object.data.status ??= "";
      await loadAs(object, scope, { processes: [] }, async (member) => {
        const server = scope.get(Engine);
        object.data.processes = startable(member, await server.processes(member.who));
      });
    },
    components: () => [{ id: "root", component: C.library }],
    actions: {
      async [A.choose]({ object, input, ctx: scope }) {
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
    on: [RunsChanged],
    // each parameter's draft at /draft/<name>, as the engine's Start form has it
    fields: PARAMETERS.map(draftField),
    data: ["title", "labels", "process", "people", "status", "refused"],
    async load(object, scope) {
      object.data.title = await scope.t("start.title", "Start {process}", {
        process: object.params.process,
      });
      object.data.labels = { start: await scope.t("start.start", "Start") };
      object.data.status ??= "";
      await loadAs(object, scope, { process: null }, async (member) => {
        const processes: LibraryProcess[] = startable(
          member,
          await scope.get(Engine).processes(member.who),
        );
        const process = processes.find((p) => p.name === object.params.process);
        if (!process) throw new RangeError(`No process ${object.params.process} to start`);
        const { name, hash, version, description, parameters, required, properties } = process;
        object.data.process = {
          ...{ name, hash, version, description, parameters, required, properties },
        };
        object.data.people = parameters.some(peopleIn) ? peopleOf(scope.workspace) : [];
        const said = (p: string) => fieldLabel(properties[p]?.title ?? p);
        object.data.labels = {
          start: await scope.t("start.start", "Start"),
          ...Object.fromEntries(
            await Promise.all(
              parameters.map(async (p) => [
                p,
                required.includes(p)
                  ? await scope.t("start.required", "{name} (required)", { name: said(p) })
                  : said(p),
              ]),
            ),
          ),
        };
        for (const p of parameters) {
          const { default: value, ...property } = properties[p] ?? {};
          const draft = value !== undefined && isJson(property) ? drafted(property, value) : value;
          object.fields[draftField(p)] ??= draft ?? "";
        }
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
        parameterField(p, object.data.process?.properties?.[p], object.data.people),
      ),
      row("actions", ["start"]),
      ...act("start", bind("/labels/start"), A.start, {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async [A.start]({ object, ctx: scope }) {
        await guarded(object, async () => {
          const who = toStart(callerOf(scope), object.params.process);
          const params = Object.fromEntries(
            parametersOf(object).map((p) => {
              const draft = object.fields[draftField(p)];
              // a choice's value is a list of one (A2UI's ChoicePicker)
              if (!Array.isArray(draft)) return [p, draft];
              return [p, peopleIn(p) === "several" ? draft.join(", ") : (draft[0] ?? "")];
            }),
          );
          const unknown = unknownPerson(scope.workspace, params);
          if (unknown) throw new RangeError(unknown);
          const run = await scope.get(Engine).start(who, object.params.process, params);
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run.run), { run: run.run });
        });
      },
    },
  }),
  viewType({
    type: RUNS_TYPE,
    title: "Runs",
    icon: "history",
    on: [RunsChanged],
    data: ["labels", "runs", "page", "status", "refused"],
    async load(object, scope) {
      object.data.labels = {
        process: await scope.t("runs.process", "Process"),
        status: await scope.t("runs.status", "Status"),
        requests: await scope.t("runs.requests", "Open requests"),
        owner: await scope.t("runs.owner", "Started by"),
        waiting: await scope.t("run.waiting", "Waiting for {user}", { user: "{user}" }),
        open: await scope.t("runs.open", "Open run"),
        empty: await scope.t("runs.empty", "No runs yet"),
      };
      object.data.status ??= "";
      await loadAs(object, scope, { runs: [], page: { total: 0 } }, async (member) => {
        const runs = visibleRuns(member, await scope.get(Engine).runs(member.who));
        object.data.page = { total: runs.length };
        object.data.runs = runs;
      });
    },
    components: () => [{ id: "root", component: C.runs }],
    actions: {
      async [A.open]({ object, input, ctx: scope }) {
        await guarded(object, async () => {
          await onRun(scope.get(Engine), scope.workspace, callerOf(scope), String(input.run));
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, input.run), { run: input.run });
        });
      },
      /** Opens a run's request as a view of the caller's. */
      async [A.request]({ object, input, ctx: scope }) {
        await guarded(object, () =>
          openRequest(scope, {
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
    on: [RunsChanged],
    data: [
      "title",
      "labels",
      "run",
      "instances",
      "requests",
      "charts",
      "waiting",
      "history",
      "user",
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
      object.data.status ??= "";
      object.data.labels = {
        states: await scope.t("run.states", "Active states"),
        requests: await scope.t("run.requests", "Requests"),
        ...(await requestLabels(scope)),
        request: await scope.t("run.request", "Open the request"),
        cancel: await scope.t("run.cancel", "Cancel the run"),
        terminate: await scope.t("run.terminate", "Terminate the run"),
        confirmCancel: await scope.t(
          "run.confirm.cancel",
          "Cancel this run? It is asked to stop, and does not go on from there.",
        ),
        confirm: await scope.t(
          "run.confirm",
          "Terminate this run? It ends at once, wherever it is.",
        ),
        keep: await scope.t("run.keep", "Keep it running"),
        debug: await scope.t("run.debug", "Debug"),
        download: await scope.t("run.download", "Download files"),
        shown: await scope.t("run.shown", "Files"),
        open: await scope.t("run.open", "Open"),
        waiting: await scope.t("run.waiting", "Waiting for {user}", { user: "{user}" }),
        instead: await scope.t("run.instead", "Answer in place of {user}", { user: "{user}" }),
        history: await scope.t("run.history", "Questions and answers"),
        outcome: await scope.t("run.outcome", "Outcome"),
        approved: await scope.t("run.approved", "Approved"),
        rejected: await scope.t("run.rejected", "Rejected"),
        declined: await scope.t("run.declined", "Declined"),
        inPlace: await scope.t("run.in-place", "{by} in place of {user}", {
          by: "{by}",
          user: "{user}",
        }),
        deadline: await scope.t("run.deadline", "No answer in time"),
        by: await scope.t("run.by", "by {user}", { user: "{user}" }),
        yes: await scope.t("run.yes", "yes"),
        no: await scope.t("run.no", "no"),
      };
      const empty = {
        run: null,
        instances: [],
        requests: [],
        charts: {},
        waiting: [],
        history: null,
        user: "",
        shown: [],
        files: {},
        uploads: {},
        preview: null,
        can: { answer: false, cancel: false, terminate: false, debug: false },
      };
      await loadAs(object, scope, empty, async (member) => {
        const who = await onRun(scope.get(Engine), workspace, member, String(object.params.run));
        const model = await scope.get(Engine).run(who, object.params.run);
        object.data.title = `${model.run.process} ${model.run.run}`;
        object.data.run = model.run;
        object.data.can = canOn(member, model.run, model.requests.length > 0);
        object.data.waiting = model.waiting;
        object.data.history = model.history;
        object.data.user = who.user;
        object.data.instances = model.instances;
        object.data.requests = model.requests;
        object.data.charts = model.charts;
        object.data.shown = model.shown;
        // each instance's files (its data and its requests' inputs), to read or preview
        object.data.files = Object.fromEntries(
          await Promise.all(
            model.instances.map(async (i) => [
              i.instance,
              await scope
                .get(Engine)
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
      });
    },
    components: () => [{ id: "root", component: C.run }],
    actions: {
      async [A.cancel]({ object, ctx: scope }) {
        await guarded(object, async () => {
          await scope
            .get(Engine)
            .cancel(
              await onRun(
                scope.get(Engine),
                scope.workspace,
                callerOf(scope),
                String(object.params.run),
              ),
              object.params.run,
            );
        });
      },
      async [A.terminate]({ object, ctx: scope }) {
        await guarded(object, async () => {
          await scope
            .get(Engine)
            .terminate(
              await onRun(
                scope.get(Engine),
                scope.workspace,
                callerOf(scope),
                String(object.params.run),
              ),
              object.params.run,
            );
        });
      },
      /** Opens the run's debugger (debug-view.ts, #483; an owner's: the server refuses any other
       * level). */
      async [A.debug]({ object, ctx: scope }) {
        await guarded(object, () => openRunDebugger(scope, String(object.params.run)));
      },
      [A.upload]: async (context) => void (await upload(context)),
      /** Reads an instance's file into the view's preview (`input`: the instance, the path, and
       * `at`, a history entry's stamp, for the file as it was then). */
      async [A.read]({ object, input, ctx: scope }) {
        await guarded(object, async () => {
          const who = await onRun(
            scope.get(Engine),
            scope.workspace,
            callerOf(scope),
            String(object.params.run),
          );
          const instance = String(input.instance ?? "root");
          const path = String(input.path);
          // at a history entry (`at`, a stamp), as it was then; now without
          const at = typeof input.at === "string" ? input.at : undefined;
          const text = await scope.get(Engine).readFile(who, object.params.run, instance, path, at);
          object.data.preview = { instance, path, text: text ?? null, ...(at ? { at } : {}) };
        });
      },
      [A.answer]: async (context) => void (await answer(context)),
      [A.decline]: async (context) => void (await decline(context)),
      /** Opens one of the run's requests as a view of the caller's. */
      async [A.request]({ object, input, ctx: scope }) {
        await guarded(object, () =>
          openRequest(scope, {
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
    on: [RunsChanged],
    data: ["title", "labels", "run", "request", "people", "can", "uploads", "status", "refused"],
    async load(object, scope) {
      const { workspace } = scope;
      const { run, key, instance } = object.params as RequestRef;
      object.data.status ??= "";
      object.data.title = await scope.t("request.title", "{process} {run}: {key}", {
        process: "",
        run,
        key,
      });
      object.data.labels = {
        ...(await requestLabels(scope)),
        open: await scope.t("request.open", "Open the run"),
        closed: await scope.t("request.closed", "This request is no longer open."),
      };
      await loadAs(
        object,
        scope,
        { run: null, request: null, people: [], can: { answer: false }, uploads: {} },
        async (member) => {
          const who = await onRun(scope.get(Engine), workspace, member, run);
          const model = await scope.get(Engine).run(who, run);
          const request =
            model.requests.find((q) => q.key === key && q.instance === instance) ?? null;
          // the request is its addressee's, or an admin's, to see (#788); answered, it is over
          const waiting = model.waiting.some((q) => q.key === key && q.instance === instance);
          if (!request && (waiting || !addressedTo(who, model.run.owner.id)))
            throw new RangeError(`No request ${key}`);
          object.data.title = await scope.t("request.title", "{process} {run}: {key}", {
            process: model.run.process,
            run,
            key,
          });
          object.data.run = model.run;
          object.data.request = request;
          object.data.people = Object.keys(request?.schema?.properties ?? {}).some(peopleIn)
            ? peopleOf(workspace)
            : [];
          object.data.can = { answer: !!request && canOn(member, model.run, true).answer };
          const at = stagedKey(instance, key);
          const staged = ((object.data.uploads ?? {}) as Record<string, unknown[]>)[at];
          object.data.uploads = request && staged ? { [at]: staged } : {};
        },
      );
    },
    components: () => [{ id: "root", component: REQUEST_COMPONENT }],
    actions: {
      [A.upload]: async (context) => void (await upload(onItsRequest(context))),
      [A.answer]: (context) => closeAnswered(context, answer),
      [A.decline]: (context) => closeAnswered(context, decline, "declined"),
      /** Opens the request's run, for the caller. */
      async [A.open]({ object, ctx: scope }) {
        await guarded(object, async () => {
          const run = String(object.params.run);
          await onRun(scope.get(Engine), scope.workspace, callerOf(scope), run);
          await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run });
        });
      },
    },
  }),
];
