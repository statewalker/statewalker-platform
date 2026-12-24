// Writing a site as a job: the fragment's Workflow "write", a request of the model per step. Its
// steps run in the app runtime, where the site and the model are (sites.ts): "begin" reads the
// contents, each "work <n>" gets the next answer and keeps where it stands beside the site's
// pages, "finish" writes the report and tells the members. After a host's restart it goes on from
// there. One started by a change of files first waits until they rest.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import type { WriteParams } from "./api.js";

/** What "begin" answers: `wait`, ask again in so many seconds; `ok` false, nothing to do. */
export interface Begun {
  ok: boolean;
  wait?: number;
}
/** What "work" answers: the pages done and how many there are, what to log, whether it is over. */
export interface Worked {
  done: boolean;
  pages: number;
  total: number;
  log: string[];
  /** Why it stopped before its end. */
  error?: string;
}

/** Only a host that stopped under a step runs it again: the runtime answers its own errors. */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 5, delay: "1 second", backoff: "constant" },
};

export class WriteFlow extends WorkflowEntrypoint<WriteParams> {
  async run(event: WorkflowEvent<WriteParams>, step: WorkflowStep) {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("A site is written as a job");
    const params = { ...event.payload };
    let begun: Begun;
    for (let n = 1; ; n++) {
      begun = (await step.do(`begin ${n}`, AGAIN, async () => runtime("begin", params))) as Begun;
      if (!begun.wait) break;
      await step.sleep(`rest ${n}`, `${begun.wait} seconds`);
    }
    if (!begun.ok) return null;
    let error: string | undefined;
    for (let n = 1; ; n++) {
      const worked = await step.do(`work ${n}`, AGAIN, async () => {
        const w = (await runtime("work", params)) as Worked;
        for (const line of w.log) await job?.log(line);
        await job?.progress({ done: w.pages, total: w.total });
        return w;
      });
      error = worked.error;
      if (worked.done) break;
    }
    const end = await step.do("finish", AGAIN, async () =>
      runtime("finish", { ...params, ...(error !== undefined && { error }) }),
    );
    // told, and the job shows it
    if (error !== undefined) throw new Error(error);
    return end;
  }
}
