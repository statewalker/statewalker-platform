// Files that wait to be read, as a job (background.ts): a part takes seconds of a processor, so each
// step reads a little, and a host that restarts goes on after the last of them. The steps run in the
// app runtime, which reads the files; what was read is kept by the server part.

import {
  type ServerContext,
  type SqlStorage,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";

/** What a step did: how much of what waits, how much still waits, of which file; `done` when none waits. */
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

export class PartsFlow extends WorkflowEntrypoint<null> {
  async run(_: WorkflowEvent<null>, step: WorkflowStep) {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("Files are read in the background as a job");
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
      if (part.done || away >= AWAY.times) return { count };
      if (away) await step.sleep(`away ${n}`, 1000 * Math.min(AWAY.seconds, 2 ** away));
    }
  }
}

/** The server part's stored state: the job started last for the files that wait, until it finds none. */
export const state = { job: s.string() };
/** The jobs being started: several files are read at once, and one job is for all. */
const starting = new WeakMap<SqlStorage, Promise<null>>();

/** Starts the job `flow` for the files that wait, unless one runs: `ended` is one that does not. */
export async function startOnce(
  { jobs, state: kept, storage }: ServerContext<typeof state>,
  flow: typeof PartsFlow,
  title: string,
  ended?: string,
): Promise<null> {
  const under = starting.get(storage);
  if (under) return under;
  const job = kept.get("job");
  if (!jobs || (job && job !== ended)) return null;
  const start = jobs.start(flow, { title, params: null }).then((id) => {
    kept.put("job", id);
    return null;
  });
  starting.set(storage, start);
  try {
    return await start;
  } finally {
    starting.delete(storage);
  }
}
