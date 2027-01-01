// A document translated, as a job: some pieces in each step, which the server part keeps, so a job goes
// on after a restart and asks for nothing twice. Then the new file is written. The steps run in the app
// runtime with the rights of the one who asked (steps.ts).

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";

export interface TranslateParams {
  uri: string;
  /** What the file was when it was asked for. */
  hash: string;
  to: string;
  from?: string;
  use: "fast" | "strong";
  folder: string;
  stem: string;
  /** Why the model answers nothing, at last. */
  refused?: string;
  /** The document is not what it was. */
  gone?: true;
}
/** How far it is. */
export interface Worked {
  done: number;
  total: number;
  /** Why the model answered nothing this time. */
  refused?: string;
  /** The document is not what it was. */
  gone?: true;
}
export type Translated =
  | { uri: string /** So many pieces stayed in the old language. */; left?: number }
  | { refused: string }
  | { changed: true };

/** How long a model that answers nothing is left alone, in seconds, before it is asked again. */
export const WAITS = { seconds: [10, 60, 240] };

const AGAIN: WorkflowStepConfig = {
  timeout: "15 minutes",
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
};

export class TranslateFlow extends WorkflowEntrypoint<TranslateParams> {
  async run(event: WorkflowEvent<TranslateParams>, step: WorkflowStep): Promise<Translated> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("A document is translated by a job");
    const params = { ...event.payload };
    let waited = 0;
    let before = -1;
    for (let n = 1; ; n++) {
      const last = waited === WAITS.seconds.length;
      const { done, total, refused, gone } = await step.do(`translate ${n}`, AGAIN, async () => {
        const its = (await runtime("translate", params, last)) as Worked;
        await job?.progress({ done: its.done, total: its.total });
        return its;
      });
      if (gone) params.gone = true;
      if (gone || done >= total) break;
      if (!refused) continue;
      if (last && done <= before) {
        params.refused = refused;
        break;
      }
      // some was translated since: it is not stuck
      if (done > before) waited = last ? waited : 0;
      before = done;
      if (!last) await step.sleep(`wait ${n}`, 1000 * (WAITS.seconds[waited++] ?? 60));
    }
    return step.do("write", AGAIN, async () => (await runtime("write", params)) as Translated);
  }
}
