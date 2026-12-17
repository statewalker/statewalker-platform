// The FSM process engine fragment's public contract (statewalker-root ADR
// fsm-process-engine-as-fragment, #783): its id, its commands, its view types and the explorer's
// surface contract. Its types are the engine's own (`@statewalker/fsm.process`'s
// `explorer/contract.ts`, statewalker-root#785); the view ids, component names and actions keep
// the engine explorer's names.

import { commandToken } from "@statewalker/core.kernel";
import type {
  Actor,
  LibraryProcess as EngineLibraryProcess,
  ExplorerModels,
  OpenRequest,
  RunInfo,
  RunInstance,
  RunListEntry,
} from "@statewalker/fsm.process";

export type { Actor, OpenRequest, RunInfo, RunInstance, RunListEntry };

export const ID = "org.statewalker.fsm-process";

export type RunStatus = RunInfo["status"];

/** The view types: the explorer's surfaces, each opened per principal (`viewId`). */
export const LIBRARY_TYPE = `${ID}/library`;
export const START_TYPE = `${ID}/start`;
export const RUNS_TYPE = `${ID}/runs`;
export const RUN_TYPE = `${ID}/run`;

/** The engine's custom components for these surfaces (its explorer's names), drawn by the
 * fragment's client half (`client/client.tsx`, on the shadcn kit). The Start form uses the basic
 * catalog, as the engine's does. */
export const EXPLORER_COMPONENTS = {
  library: "ProcessLibrary",
  runs: "RunList",
  run: "RunView",
} as const;

/** The start of each view's id: `<prefix><user>` (and `-<process>` or `-<run>`), so each member
 * has their own. */
export const viewPrefixes = {
  library: "fsm-processes-",
  start: "fsm-start-",
  runs: "fsm-runs-",
  run: "fsm-run-",
} as const;

/** What the member a view is opened for may do on it (the engine's policy, by their level). */
export interface Can {
  answer: boolean;
  cancel: boolean;
  terminate: boolean;
}

/** The actions, by surface, as the engine's explorer names them; `answer` and `decline` are the
 * run's requests', which the engine answers on its state views (here on the run's view until
 * #788 opens each request as a view of its own). */
export const EXPLORER_ACTIONS = {
  choose: "choose",
  start: "start",
  open: "open",
  cancel: "cancel",
  terminate: "terminate",
  answer: "answer",
  decline: "decline",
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
