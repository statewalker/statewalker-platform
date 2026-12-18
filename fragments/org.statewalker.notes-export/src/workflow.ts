// The notes export as a job (statewalker/statewalker-root#881; ADR jobs-as-workflows): what the old
// notes app's `export-slowly` did, as the fragment's Workflow "export", on Cloudflare's Workflow
// API (`run(event, step)`). The command gives it the notes as they were when it started; it takes
// them `batch` at a time, each batch a step that logs a line and reports its progress
// (`this.env.job`), `delayMs` apart (a sleep: a job that waits is cancelled at once). A last step
// keeps the export in the fragment's instance (`this.env.server`), once for the job: a host that
// restarts runs it again from its last completed step, so no batch runs twice and the export is
// never kept twice. A cancel aborts the step that runs, and no other starts (`JobCancelled`).

import {
  JobCancelled,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";
import type { Export, ExportJobOutput, ExportJobParams } from "./api.js";
import { fill, TEXTS } from "./texts.js";

export class ExportFlow extends WorkflowEntrypoint<ExportJobParams> {
  async run(event: WorkflowEvent<ExportJobParams>, step: WorkflowStep): Promise<ExportJobOutput> {
    const { notes, batch, delayMs, version } = event.payload;
    const texts = event.payload.texts ?? { batch: TEXTS["job.batch"], done: TEXTS["job.done"] };
    const total = notes.length;
    const exported: Note[] = [];
    for (let from = 0; from < total; from += batch) {
      if (from > 0 && delayMs > 0) await step.sleep(`pause-${from}`, delayMs);
      const to = Math.min(from + batch, total);
      const part = (await step.do(`batch-${from}`, async () => {
        const job = this.env.job;
        if (job?.signal.aborted) throw new JobCancelled(job.id);
        await job?.log(fill(texts.batch, { from: from + 1, to, total }));
        await job?.progress({ done: to, total });
        return notes.slice(from, to);
      })) as Note[];
      exported.push(...part);
    }
    const made = (await step.do("keep", async () => {
      const kept = (await this.env.server("add", exported, version, this.env.job?.id)) as Export;
      await this.env.job?.log(fill(texts.done, { count: exported.length }));
      if (!total) await this.env.job?.progress({ done: 0, total: 0 });
      return kept;
    })) as Export;
    return { id: made.id, count: made.notes.length, version: made.version };
  }
}
