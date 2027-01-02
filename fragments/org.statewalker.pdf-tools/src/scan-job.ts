// A scan made searchable, as a job: its text is recognized (org.statewalker.ocr, a job of its own),
// which takes seconds a page, then laid over its pages. The steps run in the app runtime, with the
// rights of the one who asked (scans.ts); the host keeps what each answered, so a job goes on after
// a restart.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";

export interface ScanParams {
  uri: string;
  /** What the file was when it was asked for: its pages may be others later. */
  version: string;
  /** The pages without text, from 1. */
  pages: number[];
  folder: string;
  stem: string;
}
export type ScanMade = { uri: string; pages: number } | { nothing: true };

const AGAIN: WorkflowStepConfig = {
  timeout: "5 minutes",
  retries: { limit: 3, delay: "2 seconds", backoff: "exponential" },
};
/** Asked again after so many seconds, and given up when nothing moved so often. */
const PAUSE = { least: 2, most: 60 };
const STILL = 120;

export class SearchableFlow extends WorkflowEntrypoint<ScanParams> {
  async run(event: WorkflowEvent<ScanParams>, step: WorkflowStep): Promise<ScanMade> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("A scan is made searchable by a job");
    const params = { ...event.payload };
    const total = params.pages.length;
    let before = total;
    let still = 0;
    for (let n = 1; ; n++) {
      const left = await step.do(`look ${n}`, AGAIN, async () => {
        const left = (await runtime("left", params)) as number;
        await job?.progress({ done: Math.max(0, total - left), total });
        return left;
      });
      if (!left) break;
      still = left < before ? 0 : still + 1;
      before = left;
      if (still >= STILL) throw new Error("The text of its pages is not recognized");
      // a page takes a second or more
      const pause = Math.min(PAUSE.most, Math.max(PAUSE.least, left / 2, still));
      await step.sleep(`wait ${n}`, 1000 * Math.round(pause));
    }
    return step.do("make", AGAIN, async () => (await runtime("make", params)) as ScanMade);
  }
}
