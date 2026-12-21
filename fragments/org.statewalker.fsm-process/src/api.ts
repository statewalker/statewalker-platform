// The FSM process engine fragment's public contract (statewalker-root ADR
// fsm-process-engine-as-fragment, #783), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): its id, its commands with their
// title, input, output and errors (in Valibot, plain JSON Schema at run time), its typed change,
// its view types and the explorer's surface contract. Its types are the engine's own (`@statewalker/fsm.process`'s
// `explorer/contract.ts`, statewalker-root#785); the view ids, component names and actions keep
// the engine explorer's names.

import { changeToken, commandToken } from "@statewalker/core.kernel";
import type {
  Actor,
  DebuggerPanel,
  DebuggerTarget,
  LibraryProcess as EngineLibraryProcess,
  ExplorerModels,
  OpenRequest,
  RunInfo,
  RunInstance,
  RunListEntry,
} from "@statewalker/fsm.process";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export type {
  Actor,
  DebuggerPanel,
  DebuggerTarget,
  OpenRequest,
  RunInfo,
  RunInstance,
  RunListEntry,
};

/** The debugger's contract (#786), as the engine's `debug/debugger-contract.ts` has it (the page
 * imports this file, not the engine; tests/contract.test.ts checks they are the same): each
 * panel's component, its projected fields and its actions. */
export const DEBUGGER_PANELS = {
  toolbar: { component: "RunToolbar", object: "control" },
  timeline: { component: "FlameChart", object: "timeline" },
  history: { component: "HistoryList", object: "history" },
  tree: { component: "RunTree", object: "run" },
  chart: { component: "StateChart", object: "run" },
  data: { component: "DataPanel", object: "session" },
  watches: { component: "WatchesPanel", object: "session" },
  breakpoints: { component: "BreakpointsPanel", object: "control" },
  held: { component: "HeldEventsPanel", object: "control" },
  console: { component: "QueryConsole", object: "session" },
} as const satisfies Record<DebuggerPanel, { component: string; object: string }>;

export const DEBUGGER_PANEL_NAMES = Object.keys(DEBUGGER_PANELS) as DebuggerPanel[];

export const DEBUGGER_FIELDS = {
  toolbar: { control: "object", started: "string", parameters: "object" },
  timeline: { timeline: "object" },
  history: { entries: "array", window: "object", next: "string" },
  tree: { tree: "object", expanded: "array" },
  chart: { instances: "array", charts: "object" },
  data: { instance: "object" },
  watches: { watches: "array", page: "object" },
  breakpoints: { breakpoints: "array" },
  held: { held: "array" },
  console: { results: "array" },
} as const satisfies Record<DebuggerPanel, Record<string, string>>;

export const DEBUGGER_ACTIONS = {
  toolbar: {
    continue: "continue",
    pause: "pause",
    step: "step",
    back: "back",
    restart: "restart",
    start: "start",
    cancel: "cancel",
    terminate: "terminate",
  },
  timeline: { seek: "seek", pick: "pick" },
  history: { seek: "seek", window: "window" },
  tree: { pick: "pick", expand: "expand", collapse: "collapse" },
  chart: { pick: "pick" },
  data: {},
  watches: { set: "set" },
  breakpoints: { set: "set" },
  held: { release: "release", force: "force" },
  console: { query: "query", clear: "clear" },
} as const satisfies Record<DebuggerPanel, Record<string, string>>;

export const ID = "org.statewalker.fsm-process";

export type RunStatus = RunInfo["status"];

/** The view types: the explorer's surfaces, each opened per principal (`viewId`). */
export const LIBRARY_TYPE = `${ID}/library`;
export const START_TYPE = `${ID}/start`;
export const RUNS_TYPE = `${ID}/runs`;
export const RUN_TYPE = `${ID}/run`;
/** One open request of a run, as a view of its own (#788): opened for its addressee (the run's
 * owner) or an admin, answered or declined there. */
export const REQUEST_TYPE = `${ID}/request`;
/** The debugger (#786): the targets to debug (a run or a definition), and one view type per
 * panel (`debugType(panel)`), each panel its own view. */
export const TARGETS_TYPE = `${ID}/debug-targets`;
export const debugType = (panel: DebuggerPanel) => `${ID}/debug-${panel}`;

/** The component of the debugger's targets. */
export const TARGETS_COMPONENT = "DebugTargets";

/** The engine's custom components for these surfaces (its explorer's names), drawn by the
 * fragment's client half (`client/client.tsx`, on the shadcn kit). The Start form uses the basic
 * catalog, as the engine's does. */
export const EXPLORER_COMPONENTS = {
  library: "ProcessLibrary",
  runs: "RunList",
  run: "RunView",
} as const;

/** The component of a request's view (`REQUEST_TYPE`): the request's form, drawn by the client
 * half. */
export const REQUEST_COMPONENT = "RequestView";

/** The start of each view's id: `<prefix><user>` (and `-<process>` or `-<run>`), so each member
 * has their own. */
/** A process as the runtime's path rules name it (statewalker/statewalker-root#787): a rule on
 * it covers its runs. */
export const processUri = (process: string) => `fsm-process://${encodeURIComponent(process)}`;
/** A run as the runtime's path rules name it: under its process. */
export const runUri = (process: string, run: string) =>
  `${processUri(process)}/${encodeURIComponent(run)}`;

export const viewPrefixes = {
  library: "fsm-processes-",
  start: "fsm-start-",
  runs: "fsm-runs-",
  run: "fsm-run-",
  /** `<prefix><user>-<run>-<instance>-<key>`: one view per member and request. */
  request: "fsm-request-",
  targets: "fsm-targets-",
  debug: "fsm-debug-",
} as const;

/** What the member a view is opened for may do on it (the engine's policy, by their level). */
export interface Can {
  answer: boolean;
  cancel: boolean;
  terminate: boolean;
  /** The debugger (`run.debug`): an owner's. */
  debug: boolean;
}

/** The actions, by surface, as the engine's explorer names them; `answer` and `decline` are the
 * run's requests', which the engine answers on its state views: here on the run's view and on
 * each request's own view (`REQUEST_TYPE`, #788), which `request` opens from the runs and the
 * run. */
export const EXPLORER_ACTIONS = {
  choose: "choose",
  start: "start",
  open: "open",
  cancel: "cancel",
  terminate: "terminate",
  answer: "answer",
  decline: "decline",
  /** On `runs` (`run`, `key`, `instance`) and `run` (`key`, `instance`): opens the request's own
   * view, for the caller. (A request's view opens its run's with `open`.) */
  request: "request",
  /** On `run`: opens the debugger's panels of the run (an owner's). */
  debug: "debug",
  /** On `run`: stages a file for a files request (its key, the file's name, type and bytes). */
  upload: "upload",
  /** On `run`: reads an instance's file into the run's preview. */
  read: "read",
} as const;

/** `library` `/processes`: a process the principal may start, with its parameters, each a draft
 * of the Start form at `/draft/<name>`, and the required ones. */
export interface LibraryProcess extends EngineLibraryProcess {
  parameters: string[];
  required: string[];
}

/** `run`: one run, its instances, open requests and its processes' charts. */
export type RunModel = ExplorerModels["run"];

/** The runs changed: one started, answered, declined, cancelled, terminated, imported or moved
 * by the debugger (by a command, a view's action or a job's cancel), or moved by itself (a timer:
 * the server part announces it). Every view of the fragment declares it, and the runtime half's
 * job index and request views follow it. */
export const RunsChanged = changeToken<{ run?: string }>(`${ID}/runs-changed`);

const Shown = json(
  v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) }),
);
const Run = v.pipe(v.string(), v.description("The run's id"));
const Key = v.pipe(v.string(), v.description("The request's key"));
const Reason = v.object({
  reason: v.pipe(v.string(), v.description("Why, in the engine's words")),
});
/** What the engine refuses: a run, a request or a process the caller does not see (or that does
 * not exist), or an act its policy, a rule or its checks refuse. Its message is the engine's. */
const errors = {
  "not-found": json(v.pipe(Reason, v.description("{reason}"))),
  refused: json(v.pipe(Reason, v.description("{reason}"))),
};

const ActorSchema = v.object({ kind: v.string(), id: v.string() });
const RunInfoSchema = v.object({
  run: v.string(),
  process: v.string(),
  hash: v.string(),
  owner: ActorSchema,
  status: v.string(),
  startedAt: v.optional(v.number()),
  endedAt: v.optional(v.number()),
  stamp: v.optional(v.string()),
  live: v.boolean(),
});
const RunInfoOutput = json(v.pipe(RunInfoSchema, v.description("The run as the engine has it")));
const OpenRequestSchema = v.object({
  instance: v.string(),
  state: v.string(),
  visit: v.number(),
  key: v.string(),
  kind: v.string(),
  message: v.string(),
  surface: v.string(),
});

/** Opens the caller's Processes view (the library). */
export const ShowProcesses = commandToken(`${ID}/show-processes`, {
  title: "Processes",
  access: "read",
  output: Shown,
});
/** Opens the caller's Runs view. */
export const ShowRuns = commandToken(`${ID}/show-runs`, {
  title: "Runs",
  access: "read",
  output: Shown,
});
/** Opens one run's view, for the caller. */
export const OpenRun = commandToken(`${ID}/open-run`, {
  title: "Open Run",
  access: "read",
  input: json(v.strictObject({ run: Run })),
  output: Shown,
  errors,
});

/** For agents and the JSON API. */
export const ListProcesses = commandToken(`${ID}/processes`, {
  title: "List Processes",
  access: "read",
  expose: ["agent"],
  input: json(v.strictObject({})),
  output: json(
    v.pipe(
      v.array(
        v.object({
          name: v.string(),
          hash: v.string(),
          hashes: v.array(v.string()),
          version: v.number(),
          description: v.string(),
          parameters: v.array(v.string()),
          required: v.array(v.string()),
        }),
      ),
      v.description("The processes the caller may start, with their parameters"),
    ),
  ),
  errors,
});
export const ListRuns = commandToken(`${ID}/runs`, {
  title: "List Runs",
  access: "read",
  expose: ["agent"],
  input: json(v.strictObject({})),
  output: json(
    v.pipe(
      v.array(v.object({ ...RunInfoSchema.entries, requests: v.array(OpenRequestSchema) })),
      v.description("The runs the caller may read, with their open requests; newest first"),
    ),
  ),
  errors,
});
export const StartRun = commandToken(`${ID}/start`, {
  title: "Start Run",
  access: "write",
  expose: ["agent"],
  input: json(
    v.strictObject({
      process: v.pipe(v.string(), v.description("The process to start, by its name")),
      params: v.optional(
        v.pipe(
          v.record(v.string(), v.unknown()),
          v.description("Its parameters, by name (the library lists them)"),
        ),
      ),
    }),
  ),
  output: RunInfoOutput,
  errors,
});
export const AnswerRequest = commandToken(`${ID}/answer`, {
  title: "Answer Request",
  access: "write",
  expose: ["agent"],
  input: json(
    v.strictObject({
      run: Run,
      key: Key,
      value: v.optional(v.pipe(v.unknown(), v.description("The answer, as the request asks it"))),
    }),
  ),
  output: RunInfoOutput,
  errors,
});
export const DeclineRequest = commandToken(`${ID}/decline`, {
  title: "Decline Request",
  access: "write",
  expose: ["agent"],
  input: json(
    v.strictObject({
      run: Run,
      key: Key,
      reason: v.pipe(v.string(), v.description("Why it is declined")),
    }),
  ),
  output: RunInfoOutput,
  errors,
});
export const CancelRun = commandToken(`${ID}/cancel`, {
  title: "Cancel Run",
  access: "write",
  expose: ["agent"],
  input: json(v.strictObject({ run: Run })),
  output: RunInfoOutput,
  errors,
});
/** Ends a live run at once: the app runtime's owners only (`admin`). */
export const TerminateRun = commandToken(`${ID}/terminate`, {
  title: "Terminate Run",
  access: "admin",
  expose: ["agent"],
  input: json(v.strictObject({ run: Run })),
  output: RunInfoOutput,
  errors,
});

/** Opens an open request of a run as a view of the caller's: theirs to answer when the run is
 * theirs, or they are an admin (#788); refused as missing for anyone else. `instance` picks one
 * where several instances ask the same key. */
export const OpenRequestView = commandToken(`${ID}/open-request`, {
  title: "Open Request",
  access: "read",
  input: json(
    v.strictObject({
      run: Run,
      key: Key,
      instance: v.optional(
        v.pipe(v.string(), v.description("The instance asking, where several ask the key")),
      ),
    }),
  ),
  output: Shown,
  errors,
});

/** Opens the caller's debugger targets: the runs and definitions to debug (an owner's). */
export const ShowDebugger = commandToken(`${ID}/show-debugger`, {
  title: "Debugger",
  access: "admin",
  output: Shown,
});
/** Opens the debugger's panels of a run or a definition, for the caller (an owner's). */
export const OpenDebugger = commandToken(`${ID}/open-debugger`, {
  title: "Open Debugger",
  access: "admin",
  input: json(
    v.strictObject({
      run: v.optional(v.pipe(v.string(), v.description("The run to debug"))),
      process: v.optional(
        v.pipe(v.string(), v.description("The process definition to debug, without a run")),
      ),
    }),
  ),
  output: Shown,
  errors,
});

/** An instance's files (`data/` and `inputs/`) as one zip or tar.gz archive the engine makes,
 * now or as they were at a history entry (`at`): its file name, media type and bytes (base64). */
export const DownloadFiles = commandToken(`${ID}/download-files`, {
  title: "Download Files",
  access: "read",
  expose: ["agent"],
  input: json(
    v.strictObject({
      run: Run,
      instance: v.pipe(v.string(), v.description("The run's instance whose files to archive")),
      format: v.pipe(v.picklist(["zip", "tar.gz"]), v.description("The archive's format")),
      at: v.optional(
        v.pipe(v.string(), v.description("A history entry's stamp: the files as they were then")),
      ),
    }),
  ),
  output: json(
    v.object({
      name: v.pipe(v.string(), v.description("The archive's file name")),
      type: v.pipe(v.string(), v.description("Its media type")),
      data: v.pipe(v.string(), v.description("Its bytes, in base64")),
    }),
  ),
  errors,
});

/** Imports a registered run and its scenarios (`RunFixture` of the server half), an owner's: the
 * DocSite example's registered run, for one. */
export const ImportRun = commandToken(`${ID}/import-run`, {
  title: "Import Run",
  access: "admin",
  input: json(
    v.object({
      run: v.pipe(v.string(), v.description("The registered run's id")),
      bundles: v.pipe(
        v.record(v.string(), v.record(v.string(), v.string())),
        v.description("The bundles it is pinned to: each file's bytes in base64, by path"),
      ),
      repository: v.pipe(v.string(), v.description("Its repository, a git bundle in base64")),
      index: v.pipe(v.string(), v.description("Its run index entry, in base64")),
      owner: v.pipe(ActorSchema, v.description("Its owner, a person")),
      scenarios: v.pipe(
        v.array(v.object({ id: v.string(), at: v.string(), paused: v.optional(v.boolean()) })),
        v.description("Its scenarios: alternatives of it from a step"),
      ),
    }),
  ),
  output: json(
    v.object({
      run: v.pipe(v.string(), v.description("The run imported")),
      scenarios: v.pipe(v.array(v.string()), v.description("Its scenarios' runs")),
    }),
  ),
  errors,
});
