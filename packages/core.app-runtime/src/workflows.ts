// A fragment's Workflow run on a host (statewalker/statewalker-root#879): every host's Worker
// exports one entrypoint class for the catalog's Workflows (`FragmentWorkflow`, the class its
// Workflows configuration names), and its `run(event, step)` is this. The event's params carry
// whose instance it is (core.kernel `openWorkflowEvent`): it runs that fragment's declared class,
// with the params and the id the fragment knows, and gives it the platform's `WorkflowEnv`: its
// app runtime, and its fragment's own server methods on that runtime's instance, called as the
// runtime's own work.

import {
  type Catalog,
  openWorkflowEvent,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";
import type { Env } from "./env.js";

/** Runs fragment Workflow `event`'s run: the class its fragment declares for it. `ctx` is the
 * host's entrypoint context; `fragments`, the host's namespace of fragment instances. */
export async function runFragmentWorkflow(
  catalog: Catalog,
  fragments: Pick<Env["FRAGMENT"], "getByName">,
  ctx: unknown,
  event: WorkflowEvent<unknown>,
  step: WorkflowStep,
): Promise<unknown> {
  const opened = openWorkflowEvent(event);
  if (!opened) throw new Error(`Instance ${event.instanceId} is not a fragment's Workflow`);
  const { fragment, workflow, appRuntime } = opened;
  const declared = catalog.fragments
    .get(fragment)
    ?.bindings?.workflows?.find((w) => w.name === workflow);
  if (!declared) throw new Error(`"${fragment}" declares no Workflow "${workflow}"`);
  const env: WorkflowEnv = {
    appRuntime,
    server: (method, ...args) =>
      fragments
        .getByName(`${appRuntime}/${fragment}`)
        .call("invoke", [appRuntime, fragment, method, args] as never) as Promise<unknown>,
  };
  const Flow = declared.class as unknown as new (
    ctx: unknown,
    env: WorkflowEnv,
  ) => { run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<unknown> };
  return new Flow(ctx, env).run(opened.event, step);
}

/** The name of the entrypoint class every host's Worker exports for the catalog's Workflows. */
export const FRAGMENT_WORKFLOW = "FragmentWorkflow";
