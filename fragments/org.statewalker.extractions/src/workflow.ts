// Filling the tables of a definition as a job: a few files in each step, run in the app runtime
// (fill.ts) as the one who started it, which looks each time for what was not asked yet. So nothing is
// kept of the job itself: one that was stopped, or whose host went away, loses one step at most.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import type { RunParams } from "./api.js";

/** What a step answers. `said`: a line for the job's log. */
export interface Worked {
  done: boolean;
  made: number;
  total: number;
  said?: string;
}

/** A model may fail once and answer the next time; a host that stopped runs a step again. */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "2 seconds", backoff: "exponential" },
};

export class FillFlow extends WorkflowEntrypoint<RunParams> {
  async run(event: WorkflowEvent<RunParams>, step: WorkflowStep): Promise<null> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("Tables are filled by a job");
    const params = { ...event.payload };
    const call = (name: string, method: string) =>
      step.do(name, AGAIN, async () => runtime(method, params)) as Promise<Worked>;
    let stopped: unknown;
    try {
      let worked = await call("begin", "begin");
      if (worked.said) await job?.log(worked.said);
      for (let n = 1; !worked.done; n++) {
        await job?.progress({ done: worked.made, total: worked.total });
        worked = await call(`read ${n}`, "read");
      }
    } catch (e) {
      // no model, or the month's tokens are used up: what was read so far is in the tables
      stopped = e;
    }
    await call("write", "write");
    if (stopped) throw stopped;
    return null;
  }
}
