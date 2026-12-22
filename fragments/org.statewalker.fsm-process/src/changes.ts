// The fragment's typed changes as its views declare them, in a module of their own: the debugger's
// panels (debugger.ts) and a run's debugger (debug-view.ts) import them without a cycle between
// the two.

import { changeWhen } from "@statewalker/core.kernel";
import { RunsChanged } from "./api.js";

/** `RunsChanged` for a view of one run (`params.run`, a run's debugger): it reloads for a change
 * of its run, or of every run (no `run`); a view of no run (a definition's debugger), for every
 * change (statewalker-platform#554). */
export const ItsRunChanged = changeWhen(
  RunsChanged,
  (payload, params) => !payload.run || !params.run || payload.run === params.run,
);
