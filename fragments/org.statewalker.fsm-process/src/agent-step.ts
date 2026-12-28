// One step of the model for a run's agent, as the server half asks the runtime half for it (agents.ts
// asks, model.ts answers).

import type { ModelStep } from "@statewalker/system.agents/api";

/** What the server half asks the runtime half: one step of the model for a run's agent. */
export type AgentStepRequest = {
  type: "org.statewalker.fsm-process/agent-step";
  id: string;
  /** The run, its process and its owner: the runtime half steps only while the owner may write
   * the run. */
  run: string;
  process: string;
  owner: string;
  step: ModelStep;
};

export const isAgentStepRequest = (event: unknown): event is AgentStepRequest =>
  (event as AgentStepRequest)?.type === "org.statewalker.fsm-process/agent-step";
