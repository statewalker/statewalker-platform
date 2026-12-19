// The FSM process engine fragment's public contract (statewalker-root ADR
// fsm-process-engine-as-fragment, #783): its id, its commands, its view types and the explorer's
// surface contract. Its types are the engine's own (`@statewalker/fsm.process`'s
// `explorer/contract.ts`, statewalker-root#785); the view ids, component names and actions keep
// the engine explorer's names.

import { commandToken } from "@statewalker/core.kernel";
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
/** A run's debugger as one view (#483): flame tracks, States view, event log and debug panel,
 * as the process debugger prototype's variant F. */
export const DEBUG_TYPE = `${ID}/debug`;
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
}

/** `run`: one run, its instances, open requests and its processes' charts. */
export type RunModel = ExplorerModels["run"];

type Shown = { surfaceId: string };

/** Opens the caller's Processes view (the library). */
export const ShowProcesses = commandToken<Record<string, never>, Shown>(`${ID}/show-processes`, {
  access: "read",
});
/** Opens the caller's Runs view. */
export const ShowRuns = commandToken<Record<string, never>, Shown>(`${ID}/show-runs`, {
  access: "read",
});
/** Opens one run's view, for the caller. */
export const OpenRun = commandToken<{ run: string }, Shown>(`${ID}/open-run`, { access: "read" });

/** For agents and the JSON API. */
export const ListProcesses = commandToken<Record<string, never>, LibraryProcess[]>(
  `${ID}/processes`,
  { access: "read", expose: ["agent"] },
);
export const ListRuns = commandToken<Record<string, never>, RunListEntry[]>(`${ID}/runs`, {
  access: "read",
  expose: ["agent"],
});
export const StartRun = commandToken<
  { process: string; params?: Record<string, unknown> },
  RunInfo
>(`${ID}/start`, { access: "write", expose: ["agent"] });
export const AnswerRequest = commandToken<{ run: string; key: string; value: unknown }, RunInfo>(
  `${ID}/answer`,
  { access: "write", expose: ["agent"] },
);
export const DeclineRequest = commandToken<{ run: string; key: string; reason: string }, RunInfo>(
  `${ID}/decline`,
  { access: "write", expose: ["agent"] },
);
export const CancelRun = commandToken<{ run: string }, RunInfo>(`${ID}/cancel`, {
  access: "write",
  expose: ["agent"],
});
/** Ends a live run at once: the app runtime's owners only (`admin`). */
export const TerminateRun = commandToken<{ run: string }, RunInfo>(`${ID}/terminate`, {
  access: "admin",
  expose: ["agent"],
});

/** Opens an open request of a run as a view of the caller's: theirs to answer when the run is
 * theirs, or they are an admin (#788); refused as missing for anyone else. `instance` picks one
 * where several instances ask the same key. */
export const OpenRequestView = commandToken<{ run: string; key: string; instance?: string }, Shown>(
  `${ID}/open-request`,
  { access: "read" },
);

/** Opens the caller's debugger targets: the runs and definitions to debug (an owner's). */
export const ShowDebugger = commandToken<Record<string, never>, Shown>(`${ID}/show-debugger`, {
  access: "admin",
});
/** Opens the debugger's panels of a run or a definition, for the caller (an owner's). */
export const OpenDebugger = commandToken<{ run?: string; process?: string }, Shown>(
  `${ID}/open-debugger`,
  { access: "admin" },
);

/** An instance's files (`data/` and `inputs/`) as one zip or tar.gz archive the engine makes,
 * now or as they were at a history entry (`at`): its file name, media type and bytes (base64). */
export const DownloadFiles = commandToken<
  { run: string; instance: string; format: "zip" | "tar.gz"; at?: string },
  { name: string; type: string; data: string }
>(`${ID}/download-files`, { access: "read", expose: ["agent"] });

/** Imports a registered run and its scenarios (`RunFixture` of the server half), an owner's: the
 * DocSite example's registered run, for one. */
export const ImportRun = commandToken<
  Record<string, unknown>,
  { run: string; scenarios: string[] }
>(`${ID}/import-run`, { access: "admin" });
