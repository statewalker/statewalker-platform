// The runtime half of the agents' path (statewalker/statewalker-root#789; agents.ts holds the
// server half's): it hears each step an agent state's call asks for (`AgentStepRequest`, emitted
// by the instance) and answers it with the owner's model, system.agents' `Model` (a one-shot request
// through the harness's model gateway, statewalker/statewalker-root#944), which fills the key from
// the runtime owner's vault for that request alone. No key, endpoint or token of anyone's reaches
// the instance: only the step goes out, and only the model's answer (the key cut out of it) comes
// back.
//
// An agent gets no more than its user: a step runs only while the run's owner is a member who may
// write the run (their level on the runtime, narrowed by its path rules on the run, as members.ts
// reads them), so an owner removed since, or a rule leaving them read-only there, stops it.
//
// `Model` is used where the application has it (system.agents), not `requires`d: an application
// whose agent states play their scripted stand-ins (the setting `agents`, "scripted" by default)
// needs no model. Without one, a step fails with the reason.

import { Access, type CommandScope, type ResourceAccess } from "@statewalker/core.kernel";
import { Model, type ModelStepAnswer } from "@statewalker/system.agents/api";
import { type AgentStepRequest, isAgentStepRequest } from "./agents.js";
import { ID, runUri } from "./api.js";
import { Engine } from "./link.js";

/** The run's owner's access to it now: their level, narrowed by the rules on the run. Throws for
 * one who is no longer a member. */
function ownerAccess(scope: CommandScope, request: AgentStepRequest): ResourceAccess {
  const who = scope.runtime.member(request.owner);
  const ws = scope.workspace;
  const ofMember = ws.registry.has(Access.id) ? ws.require(Access).ofMember : undefined;
  const at = ofMember?.(request.owner);
  return at ? at(runUri(request.process, request.run)) : who.level;
}

/** One step for the run's agent, as its owner may have it. */
export async function agentStep(
  scope: CommandScope,
  request: AgentStepRequest,
): Promise<ModelStepAnswer> {
  const access = ownerAccess(scope, request);
  if (access !== "write" && access !== "admin")
    throw new Error(
      `${request.owner} may not write run ${request.run}: its agent takes no step for them`,
    );
  const ws = scope.workspace;
  if (!ws.registry.has(Model.id))
    throw new Error("No model provider in this application: the agent takes no step");
  const model = ws.require(Model);
  if (!(await model.ready()))
    throw new Error("The model provider is not set: the owner's model and key are needed");
  return model.step(request.step, { caller: request.owner });
}

/** Answers the instance's agent steps while the workspace is assembled (the runtime half's
 * `start`); returns what stops it. */
export function startAgents(
  scope: CommandScope,
  f: { on(l: (e: unknown) => void): () => void },
): () => void {
  return f.on((event) => {
    if (!isAgentStepRequest(event)) return;
    void (async () => {
      const answer = await agentStep(scope, event).then(
        (answer) => ({ answer }),
        (e) => ({ error: String((e as Error)?.message ?? e) }),
      );
      // its own adapter, as the runtime: the step's answer is the runtime half's own work
      await scope.workspace.require(Engine).agentStep(event.id, answer, event.run);
    })().catch((e) => console.error(`${ID}: an agent's step was not answered:`, e));
  });
}
