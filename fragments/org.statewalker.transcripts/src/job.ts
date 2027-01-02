// A recording transcribed, as a job: it is heard a minute of work at a time, and the host keeps how far
// it is, so a job goes on after a restart. Then its text is written. The steps run in the app runtime
// with the rights of the one who asked (commands.ts).

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import { PartsFlow } from "@statewalker/fragment.ocr/background-server";
import { PASSING, type Refused } from "./service.js";
import type { State } from "./tokens.js";
import type { Format } from "./written.js";

export interface TranscribeParams {
  uri: string;
  /** What the file was when it was asked for. */
  hash: string;
  language?: string;
  /** The new file; without a format none is written, and what is said is only kept. */
  format?: Format;
  folder: string;
  stem: string;
  /** What the owner's service said at last, when it did not hear it. */
  refused?: Refused;
}
export type Transcribed =
  | { uri: string }
  | { nothing: true }
  | { kept: true }
  | { refused: Refused["why"] };

/** So often in a row a service that is too busy or gives no answer is asked again: for 15 minutes,
 * when it does not say how long. */
const TRIES = 6;

const AGAIN: WorkflowStepConfig = {
  timeout: "10 minutes",
  retries: { limit: 4, delay: "2 seconds", backoff: "exponential" },
};

/** The recordings that wait to be heard, for the search (listening.ts). */
export class ListenFlow extends PartsFlow {}

export class TranscribeFlow extends WorkflowEntrypoint<TranscribeParams> {
  async run(event: WorkflowEvent<TranscribeParams>, step: WorkflowStep): Promise<Transcribed> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("A recording is transcribed by a job");
    const params = { ...event.payload };
    let share = 0;
    for (let n = 1, tries = 0; ; n++) {
      const state = await step.do(`hear ${n}`, AGAIN, async () => {
        const { done, share, refused } = (await runtime("hear", params)) as State;
        await job?.progress({ done: Math.round(100 * share), total: 100 });
        return { done, share, ...(refused ? { refused } : {}) };
      });
      if (state.done) break;
      const { refused } = state;
      if (!refused) continue;
      // some of it was heard since: it is not stuck
      if (state.share > share) tries = 0;
      share = state.share;
      if (!PASSING.includes(refused.why) || ++tries >= TRIES) {
        params.refused = refused;
        break;
      }
      const seconds = Math.min(600, refused.after ?? 15 * 2 ** tries);
      await step.sleep(`wait ${n}`, 1000 * seconds);
    }
    return step.do("write", AGAIN, async () => (await runtime("write", params)) as Transcribed);
  }
}
