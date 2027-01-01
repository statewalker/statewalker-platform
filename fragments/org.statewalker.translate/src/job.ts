// Documents translated, as a job: some pieces in each step, which the server part keeps, so a job goes
// on after a restart and asks for nothing twice. Each new file is written once its pieces are there. The
// steps run in the app runtime with the rights of the one who asked (steps.ts).

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";

/** One document into one language. */
export interface Work {
  uri: string;
  /** What the file was when it was asked for. */
  hash: string;
  to: string;
  from?: string;
  use: "fast" | "strong";
  /** The table of terms that was asked for. */
  terms?: string;
  folder: string;
  stem: string;
  /** The translation that is brought up to date; `kept`: the file with this hash has a version. */
  into?: { uri: string; hash?: string; kept?: boolean };
}
export interface TranslateParams {
  works: Work[];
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
export type Written = {
  /** The document. */
  of: string;
  to: string;
} & (
  | {
      uri: string;
      /** So many pieces stayed in the old language. */
      left?: number;
      /** So many do not follow the project's terms. */
      unfollowed?: number;
      /** What was deleted with tracked changes stays in the old language. */
      tracked?: true;
      /** A translation that was up to date already. */
      current?: true;
      /** What a person had corrected and is no more in it, as the original changed there. */
      replaced?: string[];
      /** Written beside the old translation, which a person changed in more than its words. */
      beside?: true;
    }
  | { refused: string }
  | { changed: true }
);
export interface Translated {
  files: Written[];
}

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
    const { works } = event.payload;
    const files: Written[] = [];
    let refused: string | undefined;
    for (const [i, work] of works.entries()) {
      const { uri: of, to } = work;
      // a model that answers nothing for one document answers nothing for the next
      if (refused) {
        files.push({ of, to, refused });
        continue;
      }
      let waited = 0;
      let before = -1;
      let gone = false;
      for (let n = 1; ; n++) {
        const last = waited === WAITS.seconds.length;
        const its = await step.do(`translate ${i + 1}.${n}`, AGAIN, async () => {
          const worked = (await runtime("translate", work, last)) as Worked;
          const { done, total } = works.length > 1 ? { done: i, total: works.length } : worked;
          await job?.progress({ done, total });
          return worked;
        });
        if (its.gone) gone = true;
        if (its.gone || its.done >= its.total) break;
        if (!its.refused) continue;
        if (last && its.done <= before) {
          refused = its.refused;
          break;
        }
        // some was translated since: it is not stuck
        if (its.done > before) waited = last ? waited : 0;
        before = its.done;
        if (!last) await step.sleep(`wait ${i + 1}.${n}`, 1000 * (WAITS.seconds[waited++] ?? 60));
      }
      if (gone) files.push({ of, to, changed: true });
      else if (refused) files.push({ of, to, refused });
      else
        files.push(
          await step.do(
            `write ${i + 1}`,
            AGAIN,
            async () => (await runtime("write", work)) as Written,
          ),
        );
    }
    await step.do("tell", AGAIN, async () => {
      await runtime("tell", files);
      return null;
    });
    return { files };
  }
}
