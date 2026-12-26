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
}

/** A step the host's restart cut runs again: what it had read is kept, or read again. */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 5, delay: "1 second", backoff: "constant" },
};

export class RecognizeFlow extends WorkflowEntrypoint<null> {
  async run(_: WorkflowEvent<null>, step: WorkflowStep) {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("Text is recognized as a job");
    let count = 0;
    for (let n = 1; ; n++) {
      const part = await step.do(`part ${n}`, AGAIN, async () => {
        const part = (await runtime("part")) as Part;
        if (part.uri) await job?.log(part.uri);
        await job?.progress({ done: count + part.count, total: count + part.count + part.left });
        return part;
      });
      count += part.count;
      if (part.done) return { pages: count };
    }
  }
}
