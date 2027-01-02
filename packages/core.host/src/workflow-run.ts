// One run of a fragment's Workflow class, wherever its code is: compiled into the host
// (workflows.ts) or loaded at run time, in a dynamic worker (server-facet.ts,
// statewalker/statewalker-root#983). What it needs of the platform it asks its `WorkflowHost`. Kept
// apart, with job-run.ts, so a loaded fragment carries nothing else of the platform's.

import type {
  BigFiles,
  WorkflowClass,
  WorkflowEnv,
  WorkflowEvent,
  WorkflowStep,
} from "@statewalker/core.sdk";
import { type JobReport, type JobReportAnswer, jobRun } from "./job-run.js";

/** What a run asks of its host, bound to its app runtime, fragment, instance and starter: every
 * method may be answered over RPC (a run whose code is loaded at run time, in a dynamic worker). */
export interface WorkflowHost {
  /** The fragment's own server method on the runtime's instance (`env.server`). */
  server(method: string, args: unknown[]): Promise<unknown>;
  /** A job's report (jobs.ts `jobRun`): kept by the instance; whether a cancel was recorded, and whether the
   * run had begun before. */
  report(report: JobReport): Promise<JobReportAnswer>;
  /** The fragment's runtime step (`env.runtime`), in the app runtime. */
  runtime(method: string, args: unknown[]): Promise<unknown>;
}

/** Runs `Flow` for a run: its `WorkflowEnv` over `host`, with the fragment's `bigFiles`, and, started as a job, through `jobRun`. */
export function runWorkflowClass(
  Flow: WorkflowClass,
  ctx: unknown,
  run: { appRuntime: string; job?: true; event: WorkflowEvent<unknown> },
  step: WorkflowStep,
  host: WorkflowHost,
  bigFiles?: BigFiles,
): Promise<unknown> {
  const env: WorkflowEnv = {
    ...(bigFiles ? { bigFiles } : {}),
    appRuntime: run.appRuntime,
    server: (method, ...args) => host.server(method, args),
  };
  const make = Flow as unknown as new (
    ctx: unknown,
    env: WorkflowEnv,
  ) => { run(event: WorkflowEvent<unknown>, step: WorkflowStep): Promise<unknown> };
  if (!run.job) return new make(ctx, env).run(run.event, step);
  return jobRun(
    run.event.instanceId,
    async (r) => host.report(r),
    step,
    (job, steps) =>
      new make(ctx, { ...env, job, runtime: (method, ...args) => host.runtime(method, args) }).run(
        run.event,
        steps,
      ),
  );
}
