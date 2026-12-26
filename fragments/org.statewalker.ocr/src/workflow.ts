// The recognition of the files that wait for it, as a job: a page takes seconds of a processor, so
// each step reads a few pages, and a host that restarts goes on after the last of them. The steps
// run in the app runtime, which reads the files (index.ts); the pages are kept by the server part.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";

/** What a step did: how many pages, how many wait, of which file; `done` when none waits. */
export interface Part {
  done: boolean;
  count: number;
  left: number;
  uri?: string;
  /** The storage of what waits failed: nothing was done. */
  away?: boolean;
}

/** After how many seconds a storage that failed is tried again, at most; and how often in a row.
 * Then the job ends, and the next one starts with the next file, or once the runtime wakes. */
const AWAY = { seconds: 300, times: 60 };

/** A step the host's restart cut runs again, on some hosts only when its time is over: what it had
 * read is kept, or read again. */
const AGAIN: WorkflowStepConfig = {
  timeout: "5 minutes",
  retries: { limit: 5, delay: "1 second", backoff: "constant" },
};

export class RecognizeFlow extends WorkflowEntrypoint<null> {
  async run(_: WorkflowEvent<null>, step: WorkflowStep) {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("Text is recognized as a job");
    let count = 0;
    let away = 0;
    for (let n = 1; ; n++) {
      const part = await step.do(`part ${n}`, AGAIN, async () => {
        const part = (await runtime("part")) as Part;
        if (part.uri) await job?.log(part.uri);
        await job?.progress({ done: count + part.count, total: count + part.count + part.left });
        return part;
      });
      count += part.count;
      away = part.away ? away + 1 : 0;
      if (part.done || away >= AWAY.times) return { pages: count };
      if (away) await step.sleep(`away ${n}`, 1000 * Math.min(AWAY.seconds, 2 ** away));
    }
  }
}
