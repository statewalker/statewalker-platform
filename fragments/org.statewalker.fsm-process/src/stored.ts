// The fsm-process fragment's stored state (statewalker/statewalker-root#1027): what its main
// instance and each run's own instance keep, declared once for both (`defineServer(methods,
// { state })`), each key under the name it had in the instance's kv.

import type { ServerContext } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

export const state = {
  /** The library set the instance runs (`useLibrary`); none: "apps". */
  library: s.string(),
  /** The default agent adapter (`useAgents`); none: "scripted". */
  agents: s.string(),
  /** The sequence the runs' ids come from. */
  seq: s.integer({ default: 0 }),
  /** The runs placed in instances of their own (`run-object/<run>`, runs.ts). */
  "run-object": s.map(s.boolean()),
  /** The open requests already told to their addressees (server.ts). */
  "requests-told": s.array(s.string(), { default: [] }),
  /** The agent that started a run (`job-agent/<run>`). */
  "job-agent": s.map(s.string()),
};

/** A server method's context, its stored state typed. */
export type FsmContext = ServerContext<typeof state>;
