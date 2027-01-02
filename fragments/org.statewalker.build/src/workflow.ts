// A build as a job (statewalker/statewalker-root#882; ADR jobs-as-workflows, decision 3): the
// fragment's Workflow "build" runs one builder over one project, one step per build task. Its
// steps run in the app runtime, where the projects and the builders are (`this.env.runtime`, the
// fragment's `steps`, builds.ts): "begin" syncs the project's files into the engine, each "task
// <n>" runs the engine's next task (webrun-builder commits it with its state, in the builder
// fragment's instance), "finish" reads the problems and tells the members. A host that restarts
// mid-build runs it again from its last completed step: the tasks done are not run again, and the
// step the restart cut runs again. A cancel (system.jobs, Clean) lets the running task end and
// starts no other. A step of the chain's job (chain.ts) lasts a few seconds, whatever it waits for;
// one that the host lost for good is followed by the next, as the chain sets aside what ended it.

import {
  JobCancelled,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import { CHAIN } from "./chain-id.js";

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

/** A step that did not finish (the host restarted under it: an unfinished attempt, on CellB
 * statewalker/statewalker-platform#456) runs again: each is safe to run
 * again, as the engine commits every task with its state (a task that fails is the build's
 * problem, which the runtime answers; it never throws here). */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 5, delay: "1 second", backoff: "constant" },
};

/** The steps a job of the chain takes before another one goes on (a host runs 10,000 of an
 * instance), and how many of them in a row may be lost. */
const STEPS = 9000;
const LOST = 5;

/** The run's own end: cancelled, or ended by the engine (known by its message across RPC). */
const ended = (e: unknown) =>
  e instanceof JobCancelled ||
  (e as Error | undefined)?.name === "JobCancelled" ||
  String(e).includes("WorkflowAbortedError");

export class BuildFlow extends WorkflowEntrypoint<BuildParams> {
  async run(event: WorkflowEvent<BuildParams>, step: WorkflowStep) {
    const runtime = this.env.runtime;
    const job = this.env.job;
    if (!runtime) throw new Error("A build runs as a job");
    const params = { builder: event.payload.builder, project: event.payload.project };
    const begun = await step.do(
      "begin",
      AGAIN,
      async () => (await runtime("begin", params)) as Begun,
    );
    const chain = params.builder === CHAIN;
    let done = 0;
    let lost = 0;
    for (let n = 1; begun.ok && !(chain && n > STEPS); n++) {
      let r: TaskDone;
      try {
        r = await step.do(`task ${n}`, AGAIN, async () => {
          const r = (await runtime("task", params)) as TaskDone;
          for (const task of r.tasks) await job?.log(task);
          await job?.progress({ done: done + r.count, total: done + r.count + r.queued });
          return r;
        });
        lost = 0;
      } catch (e) {
        if (!chain || ended(e) || ++lost >= LOST) throw e;
        continue;
      }
      done += r.count;
      if (r.done) break;
    }
    return step.do("finish", AGAIN, async () => runtime("finish", params));
  }
}
