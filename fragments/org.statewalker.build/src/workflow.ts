// A build as a job (statewalker/statewalker-root#882; ADR jobs-as-workflows, decision 3): the
// fragment's Workflow "build" runs one builder over one project, one step per build task. Its
// steps run in the app runtime, where the projects and the builders are (`this.env.runtime`, the
// fragment's `steps`, builds.ts): "begin" syncs the project's files into the engine, each "task
// <n>" runs the engine's next task (webrun-builder commits it with its state, in the builder
// fragment's instance), "finish" reads the problems and tells the members. A host that restarts
// mid-build runs it again from its last completed step: the tasks done are not run again. A cancel
// (system.jobs, Clean) lets the running task end and starts no other.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.kernel";

/** Which build: a builder (its id) over a project (its folder's URI). */
export interface BuildParams {
  builder: string;
  project: string;
}

/** What "begin" answers: whether there is anything to run (not when the build could not start,
 * or another job builds this project with this builder now). */
export interface Begun {
  ok: boolean;
}

/** What a "task" step answers: the tasks it ran ("<builder> <key>"), how many it took, how many
 * are left, and whether the run is done (nothing is left, or it failed). */
export interface TaskDone {
  done: boolean;
  tasks: string[];
  count: number;
  queued: number;
}

/** A step runs once: a build task that fails is the build's problem, not a step to retry. */
const ONCE: WorkflowStepConfig = { retries: { limit: 0, delay: 0 } };

export class BuildFlow extends WorkflowEntrypoint<BuildParams> {
  async run(event: WorkflowEvent<BuildParams>, step: WorkflowStep) {
    const runtime = this.env.runtime;
    const job = this.env.job;
    if (!runtime) throw new Error("A build runs as a job");
    const params = { builder: event.payload.builder, project: event.payload.project };
    const begun = await step.do(
      "begin",
      ONCE,
      async () => (await runtime("begin", params)) as Begun,
    );
    let done = 0;
    for (let n = 1; begun.ok; n++) {
      const r = await step.do(`task ${n}`, ONCE, async () => {
        const r = (await runtime("task", params)) as TaskDone;
        for (const task of r.tasks) await job?.log(task);
        await job?.progress({ done: done + r.count, total: done + r.count + r.queued });
        return r;
      });
      done += r.count;
      if (r.done) break;
    }
    return step.do("finish", ONCE, async () => runtime("finish", params));
  }
}
