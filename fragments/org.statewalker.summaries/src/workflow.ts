// Making summaries as a job: a few of them in each step, run in the app runtime (summaries.ts), which
// looks each time for what is missing and keeps what was made. So nothing is kept of the job itself:
// one that was stopped, or whose host went away, loses at most one step.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import type { MakeParams } from "./api.js";

/** What a step answers: `wait`, files still change, ask again in so many seconds. */
export interface Worked {
  done: boolean;
  wait?: number;
  made: number;
  total: number;
}

/** A model may fail once and answer the next time. */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
};

export class MakeFlow extends WorkflowEntrypoint<MakeParams> {
  async run(event: WorkflowEvent<MakeParams>, step: WorkflowStep): Promise<null> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("Summaries are made by a job");
    const params = { ...event.payload };
    let stopped: unknown;
    for (let n = 1; ; n++) {
      let worked: Worked;
      try {
        worked = (await step.do(`make ${n}`, AGAIN, async () => runtime("make", params))) as Worked;
      } catch (e) {
        // no model, or the month's tokens are used up: told, and tried again later
        stopped = e;
        break;
      }
      if (worked.done) break;
      if (worked.wait) await step.sleep(`rest ${n}`, `${worked.wait} seconds`);
      else await job?.progress({ done: worked.made, total: worked.total });
    }
    const why = stopped instanceof Error ? stopped.message : stopped ? String(stopped) : null;
    await step.do("finish", AGAIN, async () => runtime("finish", params, why));
    if (why) throw new Error(why);
    return null;
  }
}
