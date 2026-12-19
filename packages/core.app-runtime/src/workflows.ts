// A fragment's Workflow run on a host (statewalker/statewalker-root#879): every host's Worker
// exports one entrypoint class per Workflow of its catalog (`fragmentWorkflowClasses`, each named
// `workflowClassOf(fragment, name)`, as workerd runs one Workflow per class), and its
// `run(event, step)` is this. The event's params carry whose instance it is (core.kernel
// `openWorkflowEvent`): it runs that fragment's declared class, with the params and the id the
// fragment knows, and gives it the platform's `WorkflowEnv`: its app runtime, and its fragment's
// own server methods on that runtime's instance, called as the runtime's own work. An instance
// started as a job (`ctx.jobs`) runs through `jobRun` (jobs.ts): `env.job`, steps that stop
// once it is cancelled, and `env.runtime`, the fragment's steps in its app runtime.

import {
  type Catalog,
  openWorkflowEvent,
  type Workflow,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
  workflowsOf,
} from "@statewalker/core.kernel";
import type { Env } from "./env.js";
import { type JobReport, jobRun } from "./jobs.js";

/** Runs fragment Workflow `event`'s run: the class its fragment declares for it. `ctx` is the
 * host's entrypoint context; `fragments`, the host's namespace of fragment instances. */
export async function runFragmentWorkflow(
  catalog: Catalog,
  fragments: Pick<Env["FRAGMENT"], "getByName">,
  ctx: unknown,
  event: WorkflowEvent<unknown>,
  step: WorkflowStep,
  expected?: { fragment: string; name: string },
): Promise<unknown> {
  const opened = await openWorkflowEvent(event);
  if (!opened) throw new Error(`Instance ${event.instanceId} is not a fragment's Workflow`);
  const { fragment, workflow, appRuntime } = opened;
  if (expected && (expected.fragment !== fragment || expected.name !== workflow))
    throw new Error(
      `Instance ${event.instanceId} is not one of ${expected.fragment}/${expected.name}`,
    );
  const declared = catalog.fragments
    .get(fragment)
    ?.bindings?.workflows?.find((w) => w.name === workflow);
  if (!declared) throw new Error(`"${fragment}" declares no Workflow "${workflow}"`);
  const instance = fragments.getByName(`${appRuntime}/${fragment}`);
  // a job's run acts as its starter (statewalker/statewalker-root#880): its calls carry the
  // envelope the call that started it had, so the instance checks their access, not the runtime's
  const envelope = opened.job && opened.caller ? { appRuntime, ...opened.caller } : undefined;
  const env: WorkflowEnv = {
    appRuntime,
    server: (method, ...args) =>
      instance.call("invoke", [
        appRuntime,
        fragment,
        method,
        args,
        ...(envelope ? [envelope] : []),
      ] as never) as Promise<unknown>,
  };
  const Flow = declared.class as unknown as new (
    ctx: unknown,
    env: WorkflowEnv,
  ) => { run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<unknown> };
  if (!opened.job) return new Flow(ctx, env).run(opened.event, step);
  // started as a job (ctx.jobs, statewalker/statewalker-root#880): its progress, log and cancel
  const id = opened.event.instanceId;
  const report = (r: JobReport) =>
    instance.call("jobReport", [appRuntime, fragment, id, r] as never) as Promise<{
      cancelled: boolean;
    }>;
  // its steps in the app runtime (the fragment's `steps`, statewalker/statewalker-root#882),
  // through its instance, which the host pins to this runtime and fragment
  const runtime = (method: string, ...args: unknown[]) =>
    instance.call("jobStep", [appRuntime, fragment, id, method, args] as never) as Promise<unknown>;
  return jobRun(id, report, step, (job, steps) =>
    new Flow(ctx, { ...env, job, runtime }).run(opened.event, steps),
  );
}

/** A class a host's Worker can extend for its Workflows: `cloudflare:workers`' WorkflowEntrypoint
 * on workerd and Cloudflare, CellB's, or none. */
export type WorkflowBase = abstract new (ctx: never, env: never) => object;

/** A Workflow class a host's Worker exports. */
export type FragmentWorkflowClass = new (
  ctx: never,
  env: never,
) => { run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<unknown> };

/** The entrypoint classes of the catalog's Workflows, by `workflowClassOf` name: each extends
 * `Base` and runs its Workflow's instances (`runFragmentWorkflow`), its server methods on the
 * fragment instances `fragmentsOf(env)` reaches. */
export function fragmentWorkflowClasses<E>(
  catalog: Catalog,
  Base: WorkflowBase,
  fragmentsOf: (env: E) => Pick<Env["FRAGMENT"], "getByName">,
): Record<string, FragmentWorkflowClass> {
  const out: Record<string, FragmentWorkflowClass> = {};
  for (const w of workflowsOf(catalog)) {
    const expected = { fragment: w.fragment, name: w.name };
    // biome-ignore lint/suspicious/noExplicitAny: the host's base class keeps ctx and env
    const Flow = class extends (Base as any) {
      run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
        // biome-ignore lint/suspicious/noExplicitAny: the base class's own fields
        const self = this as any;
        return runFragmentWorkflow(catalog, fragmentsOf(self.env), self.ctx, event, step, expected);
      }
    };
    Object.defineProperty(Flow, "name", { value: w.className });
    out[w.className] = Flow as unknown as FragmentWorkflowClass;
  }
  return out;
}

/** The catalog's Workflow bindings a Worker's `env` holds, by binding: what its fragment cells give
 * the fragments that declare them (core.kernel `bindingsOf`). */
export function workflowBindings(catalog: Catalog, env: object): Record<string, Workflow> {
  const bound = env as Record<string, Workflow | undefined>;
  const out: Record<string, Workflow> = {};
  for (const w of workflowsOf(catalog)) {
    const binding = bound[w.binding];
    if (binding) out[w.binding] = binding;
  }
  return out;
}
