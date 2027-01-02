// The FSM process engine fragment's public contract (statewalker-root ADR
// fsm-process-engine-as-fragment, #783), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012, as amended #1023): its id, its
// commands with their title, input, output and errors, its adapter (the runtime half's only gateway
// to its server part, `ServerOf<EngineApi>` in server.ts), its typed change, its view types and the
// explorer's surface contract. Every key is `<id>/<local>`, built by `declare(ID)` from the id
// written once; the schemas are core.sdk's (`s.*`, plain JSON Schema). Its types are the engine's
// own (`@statewalker/fsm.process`'s `explorer/contract.ts`, statewalker-root#785); the view ids,
// component names and actions keep the engine explorer's names.

import type { CommandAccess } from "@statewalker/core.sdk";
import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import type {
  Actor,
  Breakpoint,
  DebuggerModels,
  DebuggerPanel,
  DebuggerRead,
  DebuggerTarget,
  LibraryProcess as EngineLibraryProcess,
  ExplorerModels,
  InputRequest,
  OpenRequest,
  RunControlState,
  RunInfo,
  RunInstance,
  RunListEntry,
  StagedUpload,
} from "@statewalker/fsm.process";
import type { ModelStepAnswer } from "@statewalker/system.agents/api";
import type { Run as DebugRun } from "./debug-run.js";

export type {
  Actor,
  DebuggerPanel,
  DebuggerTarget,
  OpenRequest,
  RunInfo,
  RunInstance,
  RunListEntry,
  StagedUpload,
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

const { command, adapter, change, key } = declare(ID);

/** The view types: the explorer's surfaces, each opened per principal (`viewId`). */
export const LIBRARY_TYPE = key("library");
export const START_TYPE = key("start");
export const RUNS_TYPE = key("runs");
export const RUN_TYPE = key("run");
/** One open request of a run, as a view of its own (#788): opened for its addressee (the run's
 * owner) or an admin, answered or declined there. */
export const REQUEST_TYPE = key("request");
/** The debugger (#786): the targets to debug (a run or a definition), and one view type per
 * panel (`debugType(panel)`), each panel its own view. */
export const TARGETS_TYPE = key("debug-targets");
export const debugType = (panel: DebuggerPanel) => key(`debug-${panel}`);
/** A run's debugger as one view (#483): flame tracks, States view, event log and debug panel,
 * as the process debugger prototype's variant F. */
export const DEBUG_TYPE = key("debug");
/** Its component, drawn by the client half. */
export const DEBUG_COMPONENT = "ProcessDebugger";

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
  /** A run's debugger as one view (#483): `<prefix><user>-<run>`. Not `debug`'s, whose panels'
   * surfaces match it. */
  debugger: "fsm-debugger-",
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
  /** Each parameter's JSON Schema, as the process declares it. */
  properties: Record<string, ParameterProperty>;
}
/** What the Start form reads of a parameter's schema. */
export type ParameterProperty = {
  type?: string;
  title?: string;
  enum?: unknown[];
  default?: unknown;
};

/** `run`: one run, its instances, open requests and its processes' charts. */
export type RunModel = ExplorerModels["run"];

/** One run as its view shows it (`EngineApi.run`): the engine's projection, each open request
 * with what its form needs (its answer's schema, a choice's options, a files request's limits),
 * and the files its states show, to preview. */
export type RunView = Omit<RunModel, "requests"> & {
  requests: (OpenRequest & { to: string } & Partial<
      Pick<InputRequest, "schema" | "options" | "files">
    >)[];
  /** Whom the run waits for: every open request's addressee, for whoever reads the run. */
  waiting: Waiting[];
  history: RunHistory;
  shown: { instance: string; key: string; path: string | undefined; label: string | undefined }[];
};

/** An open request as whoever reads its run knows it: whom it waits for, not what it asks. */
export type Waiting = { instance: string; key: string; to: string };

/** A question a run asked, as its history lists it (history.ts). */
export type AskedQuestion = {
  instance: string;
  key: string;
  kind: string;
  message: string;
  at?: number;
  /** The person it is addressed to, when it names one. */
  to?: string;
  /** The titles of its answer's fields, and a choice's options. */
  titles: Record<string, string>;
  options?: { value: string; label?: string }[];
  /** `by`: who answered (nobody: its deadline did), `inPlaceBy`: an owner who did it for them. */
  answer?: {
    by?: string;
    inPlaceBy?: string;
    at: number;
    value?: Record<string, unknown>;
    declined?: string;
  };
};

/** What a run asked, and once it ended, its outcome and what it gave (history.ts). */
export type RunHistory = {
  asked: AskedQuestion[];
  status?: "completed" | "failed" | "cancelled" | "terminated";
  endedAt?: number;
  /** The process's own words for how it ended. */
  outcome?: string;
  /** Who gave the run its last answer. */
  by?: string;
  results?: Record<string, unknown>;
};

/** A run as the Jobs views list it (jobs.ts). */
export type RunJob = {
  run: string;
  process: string;
  owner: string;
  status: RunInfo["status"];
  startedAt?: number;
  endedAt?: number;
  agent?: string;
  /** It has an open request (statewalker-platform#461): it waits on a person's answer. */
  waitsOn?: "request";
  /** Once completed, where it asked somebody, as `jobRun` reads it: the words its chart has for how it
   * ended; with its last question and who answered, where the run itself asked it. */
  outcome?: { asked?: string; said: string; by?: string };
};

/** A run's log as a job's: its history entries, numbered from 1, and the last one's number. */
export type JobLog = { log: { stamp: number; at: number; text: string }[]; stamp: number };

/** An open request of a live run, as the runtime half opens its view and tells its addressee
 * (requests.ts): its run, the run's process and owner, whom it is addressed to (the person it
 * names, or the run's owner), and the request. */
export type AddressedRequest = {
  run: string;
  process: string;
  owner: string;
  to: string;
  instance: string;
  key: string;
  visit: number;
  kind: string;
  message: string;
};

/** The runtime half's answer to an agent's step (agents.ts, model.ts): the model's step, or why
 * there is none. */
export type AgentStepAnswer = { answer: ModelStepAnswer } | { error: string };

/** A request's file, as an upload carries it: its name, media type and bytes (base64). */
export type UploadedFile = { name: string; type: string; data: string };

/** An archive of an instance's files: its file name, media type and bytes (base64). */
export type FilesArchive = { name: string; type: string; data: string };

/** A registered run to import (statewalker-fsm's DocSite example keeps one, `examples/run`): its
 * id, the bundles it is pinned to (each file's bytes in base64, by its path in the bundle), its
 * repository as a git bundle and its run index entry (base64), and its scenarios: alternatives of
 * it from a step (`at`), their agents replaying the run's recorded calls, opened paused or not. */
export type RunFixture = {
  run: string;
  bundles: Record<string, Record<string, string>>;
  repository: string;
  index: string;
  owner: { kind: "person"; id: string };
  scenarios: { id: string; at: string; paused?: boolean }[];
};

/** What a debugger's panel shows: every panel's context, the panel's model (the timeline read
 * apart, only for it). */
export type DebuggerPanelRead = Omit<DebuggerRead, "models"> & {
  models: { [P in DebuggerPanel]?: DebuggerModels[P] };
};

/** A caller as the engine sees it: core.sdk's `Principal`, written here because an api.ts
 * takes only tokens, schema and storage types from core.sdk. */
export interface Principal {
  user: string;
  teams?: string[];
  level: CommandAccess;
  agent?: string;
}

/** The engine of the app runtime, as the commands, the views and the runtime half's own work
 * reach it: the runtime half's only gateway to the server part (its adapter `Engine`, link.ts),
 * internal to the fragment. Through a command or a view's action it acts as their caller; through
 * a view's load or the runtime half's own work (its `start`'s `scope.get(Engine)`), as the runtime. Each
 * call first tells the instance the workspace's library set and agents (the settings `library`
 * and `agents`), once per workspace; the acts that move the runs announce `RunsChanged`. The
 * member a call names (`who`) is the one the runtime half authorized: the engine's policy grants
 * by their level (members.ts). The server part's methods are checked against it
 * (`ServerOf<EngineApi>`, server.ts). What the engine refuses is thrown, its message the
 * engine's: the commands answer it as their declared `not-found` or `refused` (commands.ts), the
 * views show it. */
export interface EngineApi {
  /** Runs the library set `set`: "apps" or "examples". */
  useLibrary(set: string): Promise<void>;
  /** Runs the agent states nothing binds on `name`: "scripted" or "model". */
  useAgents(name: string): Promise<void>;
  /** The runtime half's answer to an agent's step: true when a call was waiting for it. */
  agentStep(id: string, answer: AgentStepAnswer, run?: string): Promise<boolean>;
  /** The processes `who` may start. */
  processes(who: Principal): Promise<LibraryProcess[]>;
  /** Starts a run of `process`; the run. */
  start(
    who: Principal,
    process: string,
    params?: Record<string, unknown>,
    runId?: string,
  ): Promise<RunInfo>;
  /** Every run as a job, read as `who` (the runtime's own work without). */
  jobRuns(who?: Principal): Promise<RunJob[]>;
  /** One run as a job, with its log after the `since`-th history entry. */
  jobRun(who: Principal, run: string, since?: number): Promise<RunJob & JobLog>;
  /** Every open request of the live runs, and those not told yet (`fresh`), now marked told. */
  requests(): Promise<{ open: AddressedRequest[]; fresh: AddressedRequest[] }>;
  /** The process `run` is of; undefined for no such run. */
  processOf(run: string): Promise<string | undefined>;
  /** The runs `who` reads, each with the open requests addressed to them. */
  runs(who: Principal): Promise<(RunListEntry & { waiting: Waiting[] })[]>;
  /** One run as its view shows it. */
  run(who: Principal, run: string): Promise<RunView>;
  /** Answers the open request `key` (of `instance`, when several instances ask it). */
  answer(
    who: Principal,
    run: string,
    key: string,
    value: unknown,
    instance?: string,
  ): Promise<RunInfo>;
  /** Declines the open request `key` with a reason. */
  decline(
    who: Principal,
    run: string,
    key: string,
    reason: string,
    instance?: string,
  ): Promise<RunInfo>;
  /** Stages a file for the run's open files request `key`. */
  upload(
    who: Principal,
    run: string,
    key: string,
    file: UploadedFile,
    instance?: string,
  ): Promise<StagedUpload>;
  /** An instance's files as one archive, now or at a history entry (`at`). */
  archive(
    who: Principal,
    run: string,
    instance: string,
    format: "zip" | "tar.gz",
    at?: string,
  ): Promise<FilesArchive>;
  /** Imports a registered run and its scenarios (an owner's). */
  importRun(who: Principal, fixture: RunFixture): Promise<{ run: string; scenarios: string[] }>;
  /** The paths of an instance's files. */
  files(who: Principal, run: string, instance: string): Promise<string[]>;
  /** An instance's file as text, now or at a history entry (`at`). */
  readFile(
    who: Principal,
    run: string,
    instance: string,
    path: string,
    at?: string,
  ): Promise<string | undefined>;
  /** Ends a live run at once. */
  terminate(who: Principal, run: string): Promise<RunInfo>;
  /** Cancels a live run. */
  cancel(who: Principal, run: string): Promise<RunInfo>;
  /** The debugger's panels of `target` for the member: the context and `panel`'s model. */
  debugRead(
    who: Principal,
    target: DebuggerTarget,
    panel: DebuggerPanel,
  ): Promise<DebuggerPanelRead>;
  /** An action of a debugger's panel, as the member; the run a Start or a Restart from here
   * created, to open. */
  debugAct(
    who: Principal,
    target: DebuggerTarget,
    panel: DebuggerPanel,
    action: string,
    input?: Record<string, unknown>,
  ): Promise<{ started: string | null }>;
  /** A run as its debugger draws it (#483): its model, from its history and its processes'
   * charts, and, while it is live, its Run control. An owner's. */
  debugRun(
    who: Principal,
    run: string,
  ): Promise<{
    model: DebugRun;
    live: boolean;
    status: RunInfo["status"];
    control: RunControlState | null;
  }>;
  /** The debugger's expressions, each over the data given with it. An owner's. */
  evaluate(who: Principal, asked: Evaluation[]): Promise<Evaluated[]>;
  /** A live act of the debugger on `run` (#483): does it, or throws its refusal. */
  debugControl(who: Principal, run: string, control: DebugControl): Promise<void>;
}
/** An expression of a run's debugger (a watch, a breakpoint's condition) and what it reads. */
export interface Evaluation {
  expression: string;
  context: Record<string, unknown>;
}
/** Its value, or why there is none. */
export type Evaluated = { value: unknown } | { error: string };
/** A live act of a run's debugger (#483): Run control's continue, pause, step, force, breakpoints. */
export type DebugControl =
  | { act: "continue" | "pause" }
  | { act: "step"; kind?: "into" | "over" | "out"; instance?: string }
  | { act: "force"; event: string; instance?: string }
  | { act: "breakpoints"; breakpoints: Breakpoint[] };
/** The fragment's own gateway to its server part (link.ts). */
export const Engine = adapter<EngineApi>("engine");

/** The runs changed: one started, answered, declined, cancelled, terminated, imported or moved
 * by the debugger (by a command, a view's action or a job's cancel), or moved by itself (a timer:
 * the server part announces it). Every view of the fragment declares it, and the runtime half's
 * job index and request views follow it. */
export const RunsChanged = change<{ run?: string }>("runs-changed");

const Shown = s.object({ surfaceId: s.string({ description: "The view's surface" }) });
const Run = s.string({ description: "The run's id" });
const Key = s.string({ description: "The request's key" });
const Reason = (description: string) =>
  s.object({ reason: s.string({ description: "Why, in the engine's words" }) }, { description });
/** What the engine refuses: a run, a request or a process the caller does not see (or that does
 * not exist), or an act its policy, a rule or its checks refuse. Its message is the engine's. */
const errors = {
  "not-found": Reason("{reason}"),
  refused: Reason("{reason}"),
};

const actorShape = { kind: s.string(), id: s.string() };
const runInfoShape = {
  run: s.string(),
  process: s.string(),
  hash: s.string(),
  owner: s.object(actorShape),
  status: s.string(),
  startedAt: s.optional(s.number()),
  endedAt: s.optional(s.number()),
  stamp: s.optional(s.string()),
  live: s.boolean(),
};
const RunInfoOutput = s.object(runInfoShape, { description: "The run as the engine has it" });
const OpenRequestSchema = s.object({
  instance: s.string(),
  state: s.string(),
  visit: s.number(),
  key: s.string(),
  kind: s.string(),
  message: s.string(),
  surface: s.string(),
  schema: s.optional(
    s.record(s.unknown(), { description: "The JSON Schema of its answer (`value` of `answer`)" }),
  ),
  options: s.optional(s.array(s.unknown(), { description: "A choice's options" })),
});

/** Opens the caller's Processes view (the library). */
export const ShowProcesses = command("show-processes", {
  title: "Processes",
  categories: ["Activity"],
  tags: ["processes", "activity"],
  access: "read",
  output: Shown,
});
/** Opens the caller's Runs view. */
export const ShowRuns = command("show-runs", {
  title: "Runs",
  categories: ["Activity"],
  tags: ["processes", "activity"],
  access: "read",
  output: Shown,
});
/** Opens one run's view, for the caller. */
export const OpenRun = command("open-run", {
  title: "Open Run",
  categories: ["Activity"],
  tags: ["processes"],
  access: "read",
  input: { run: Run },
  output: Shown,
  errors,
});

/** For agents and the JSON API. */
export const ListProcesses = command("processes", {
  title: "List Processes",
  description:
    "Lists the processes (workflows) that can be started, with the parameters each needs.",
  categories: ["Activity"],
  tags: ["processes.read"],
  keywords: ["workflow", "automation"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.array(
    s.object({
      name: s.string(),
      hash: s.string(),
      hashes: s.array(s.string()),
      version: s.number(),
      description: s.string(),
      parameters: s.array(s.string()),
      required: s.array(s.string()),
      properties: s.record(s.unknown(), {
        description: "Each parameter's JSON Schema, by its name",
      }),
    }),
    { description: "The processes the caller may start, with their parameters" },
  ),
  errors,
});
export const ListRuns = command("runs", {
  title: "List Runs",
  description:
    "Lists the runs of processes, with their state and the requests that wait for an answer: what each asks, and the schema of its answer.",
  categories: ["Activity"],
  tags: ["processes.read"],
  keywords: ["workflow", "instances", "pending"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.array(s.object({ ...runInfoShape, requests: s.array(OpenRequestSchema) }), {
    description: "The runs the caller may read, with their open requests; newest first",
  }),
  errors,
});
export const StartRun = command("start", {
  title: "Start Run",
  description: "Starts a process (a workflow) with its parameters.",
  categories: ["Activity"],
  tags: ["processes.run", SENDS_OUT],
  keywords: ["workflow", "run", "launch", "automation"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    process: s.string({
      description: "The process to start, by its name (as `processes` gives it)",
    }),
    params: s.optional(
      s.record(s.unknown(), { description: "Its parameters, by name (the library lists them)" }),
    ),
  },
  output: RunInfoOutput,
  errors,
});
export const AnswerRequest = command("answer", {
  title: "Answer Request",
  description:
    "Answers a request that a running process waits for. Ask the person what to answer, unless they told you: a process asks what it needs them to decide.",
  categories: ["Activity"],
  tags: ["processes.write", SENDS_OUT],
  keywords: ["workflow", "approve", "reply", "form"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    run: Run,
    key: Key,
    value: s.optional(
      s.unknown({
        description: "The answer: a value that fits the request's `schema`, as `runs` gives it",
      }),
    ),
  },
  output: RunInfoOutput,
  errors,
});
export const DeclineRequest = command("decline", {
  title: "Decline Request",
  description: "Declines a request that a running process waits for.",
  categories: ["Activity"],
  tags: ["processes.write"],
  keywords: ["workflow", "reject", "refuse"],
  access: "write",
  expose: ["agent", "mcp"],
  input: { run: Run, key: Key, reason: s.string({ description: "Why it is declined" }) },
  output: RunInfoOutput,
  errors,
});
export const CancelRun = command("cancel", {
  title: "Cancel Run",
  description: "Asks a running process to stop.",
  categories: ["Activity"],
  tags: ["processes.run"],
  keywords: ["workflow", "stop", "abort"],
  access: "write",
  expose: ["agent", "mcp"],
  input: { run: Run },
  output: RunInfoOutput,
  errors,
});
/** Ends a live run at once: the app runtime's owners only (`admin`). */
export const TerminateRun = command("terminate", {
  title: "Terminate Run",
  description: "Ends a running process at once.",
  categories: ["Activity"],
  tags: ["processes.run"],
  keywords: ["workflow", "kill", "stop", "force"],
  access: "admin",
  expose: ["agent", "mcp"],
  input: { run: Run },
  output: RunInfoOutput,
  errors,
});

/** Opens an open request of a run as a view of the caller's: theirs to answer when the run is
 * theirs, or they are an admin (#788); refused as missing for anyone else. `instance` picks one
 * where several instances ask the same key. */
export const OpenRequestView = command("open-request", {
  title: "Open Request",
  categories: ["Activity"],
  tags: ["processes"],
  access: "read",
  input: {
    run: Run,
    key: Key,
    instance: s.optional(
      s.string({ description: "The instance asking, where several ask the key" }),
    ),
  },
  output: Shown,
  errors,
});

/** Opens the caller's debugger targets: the runs and definitions to debug (an owner's). */
export const ShowDebugger = command("show-debugger", {
  title: "Debugger",
  categories: ["Activity"],
  tags: ["processes", "activity"],
  access: "admin",
  output: Shown,
});
/** Opens the debugger's panels of a run or a definition, for the caller (an owner's). */
export const OpenDebugger = command("open-debugger", {
  title: "Open Debugger",
  categories: ["Activity"],
  tags: ["processes"],
  access: "admin",
  input: {
    run: s.optional(s.string({ description: "The run to debug" })),
    process: s.optional(
      s.string({ description: "The process definition to debug, without a run" }),
    ),
  },
  output: Shown,
  errors,
});

/** An instance's files (`data/` and `inputs/`) as one zip or tar.gz archive the engine makes,
 * now or as they were at a history entry (`at`): its file name, media type and bytes (base64). */
export const DownloadFiles = command("download-files", {
  title: "Download Files",
  description: "Gives the files of a run as one archive.",
  categories: ["Activity"],
  tags: ["processes.read"],
  keywords: ["workflow", "zip", "export"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    run: Run,
    instance: s.string({ description: "The run's instance whose files to archive" }),
    format: s.enum(["zip", "tar.gz"], { description: "The archive's format" }),
    at: s.optional(
      s.string({ description: "A history entry's stamp: the files as they were then" }),
    ),
  },
  output: s.object({
    name: s.string({ description: "The archive's file name" }),
    type: s.string({ description: "Its media type" }),
    data: s.string({ description: "Its bytes, in base64" }),
  }),
  errors,
});

/** Imports a registered run and its scenarios (`RunFixture`), an owner's: the DocSite example's
 * registered run, for one. */
export const ImportRun = command("import-run", {
  title: "Import Run",
  categories: ["Activity"],
  tags: ["processes.write"],
  access: "admin",
  input: s.object({
    run: s.string({ description: "The registered run's id" }),
    bundles: s.record(s.record(s.string()), {
      description: "The bundles it is pinned to: each file's bytes in base64, by path",
    }),
    repository: s.string({ description: "Its repository, a git bundle in base64" }),
    index: s.string({ description: "Its run index entry, in base64" }),
    owner: s.object(actorShape, { description: "Its owner, a person" }),
    scenarios: s.array(
      s.object({ id: s.string(), at: s.string(), paused: s.optional(s.boolean()) }),
      { description: "Its scenarios: alternatives of it from a step" },
    ),
  }),
  output: s.object({
    run: s.string({ description: "The run imported" }),
    scenarios: s.array(s.string(), { description: "Its scenarios' runs" }),
  }),
  errors,
});
