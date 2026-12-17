// The FSM process engine fragment's public contract (statewalker-root ADR
// fsm-process-engine-as-fragment, #783): its id, its commands, its view types and the explorer's
// surface contract. The contract mirrors `@statewalker/fsm-process.core`'s
// `explorer/contract.ts` (surface ids, fields, actions, component names) and is replaced by an
// import of it once the engine is on npm (statewalker-root#785).

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.fsm-process";

/** Who performs an act, as `@statewalker/fsm-process.core` names it (core/ports.ts). */
export type Actor = {
  kind: "person" | "agent" | "service" | "autopilot";
  id: string;
  name?: string;
};

export type RunStatus = "running" | "completed" | "cancelled" | "terminated" | "failed";

/** The view types: the explorer's surfaces, each opened per principal (`viewId`). */
export const LIBRARY_TYPE = `${ID}/library`;
export const START_TYPE = `${ID}/start`;
export const RUNS_TYPE = `${ID}/runs`;
export const RUN_TYPE = `${ID}/run`;

/** The engine's custom components for these surfaces, drawn by the fragment's client half
 * (`client/client.tsx`, on the shadcn kit) until the engine's own renderer is on npm (#785). The
 * Start form uses the basic catalog, as the engine's does. */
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

/** `library` `/processes`: a process the principal may start. */
export interface LibraryProcess {
  name: string;
  hash: string;
  hashes: string[];
  version: number;
  description: string;
  /** Its parameters, each a draft of the Start form at `/draft/<name>`. */
  parameters: string[];
  /** The parameters a start must give. */
  required: string[];
}

export interface RunInfo {
  run: string;
  process: string;
  hash: string;
  owner: Actor;
  status: RunStatus;
  startedAt?: number;
  endedAt?: number;
  live: boolean;
}

/** An open request of a run. */
export interface OpenRequest {
  instance: string;
  state: string;
  visit: number;
  key: string;
  kind: string;
  message: string;
  /** The id of its surface on the run's state views. */
  surface: string;
}

export interface RunInstance {
  instance: string;
  process: string;
  hash: string;
  status: string;
  /** Its active path, from its chart's own key down. */
  path: string[];
}

export type RunListEntry = RunInfo & { requests: OpenRequest[] };

/** `run`: one run, its instances and open requests (charts once the engine is in). */
export interface RunModel {
  run: RunInfo;
  instances: RunInstance[];
  requests: OpenRequest[];
}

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
