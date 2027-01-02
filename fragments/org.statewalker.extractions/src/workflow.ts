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
  /** Seconds until there is something to read: the files that are left still change. */
  wait?: number;
  /** Why it ends before all is read. */
  stop?: string;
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
    const call = (name: string, method: string, ...more: (string | null)[]) =>
      step.do(name, AGAIN, async () => runtime(method, params, ...more)) as Promise<Worked>;
    let stopped: unknown;
    try {
      let worked = await call("begin", "begin");
      if (worked.stop) throw new Error(worked.stop);
      if (worked.said) await job?.log(worked.said);
      let read = false;
      for (let n = 1; !worked.done; n++) {
        if (worked.wait) {
          // what was read is in the tables while the others rest
          if (read) await call(`write ${n}`, "write");
          read = false;
          await step.sleep(`rest ${n}`, `${worked.wait} seconds`);
        } else read = n > 1;
        await job?.progress({ done: worked.made, total: worked.total });
        worked = await call(`read ${n}`, "read");
        if (worked.stop) throw new Error(worked.stop);
      }
    } catch (e) {
      // no model, or the month's tokens are used up: what was read so far is in the tables
      stopped = e;
    }
    try {
      const { stop } = await call("write", "write");
      if (stop) throw new Error(stop);
    } catch (e) {
      stopped ??= e;
    }
    try {
      for (let n = 1, sent = false; !sent; n++) {
        const worked = await call(`send ${n}`, "send");
        if (worked.stop) throw new Error(worked.stop);
        sent = worked.done;
        if (!sent) await job?.progress({ done: worked.made, total: worked.total });
      }
    } catch (e) {
      // a database that is out of reach: the files of the tables are written, and the next job sends
      stopped ??= e;
    }
    const why = stopped instanceof Error ? stopped.message : stopped ? String(stopped) : null;
    await call("finish", "finish", why);
    if (stopped) throw stopped;
    return null;
  }
}
