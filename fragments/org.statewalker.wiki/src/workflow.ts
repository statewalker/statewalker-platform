// The wiki's background re-index, as a job (statewalker-platform#323, statewalker/statewalker-root#883):
// its Workflow `ReindexFlow`, named `REINDEX_FLOW` (Cloudflare's API, `run(event, step)`),
// started by the runtime half (background.ts) when a wiki's pages change, as the runtime's own work. One step per wiki: the
// step asks the fragment's instance (`this.env.server("requestIndex")`), which tells the runtime
// half (`ServerContext.emit`); the runtime half brings that wiki's part of the search index up to
// date (the search fragment's `reindex`, on the runtime: only the runtime cell reaches the
// projects' files) and answers with the event `indexed-<n>` (`indexed`, server.ts), which the
// Workflow waits for. Then it logs the wiki's report and its progress (`this.env.job`).
//
// A cancel ends the job at once while it waits, and no next wiki starts. An answer that never
// comes (the runtime restarted while it indexed) ends the job after `WAIT` as errored: the next
// change starts another, and a search brings the index up to date anyway.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";
import type { IndexReport, ReindexParams } from "./api.js";

/** How long a step waits for the runtime's answer. */
export const WAIT = "10 minutes";

/** What the runtime half answers a step with: its wiki's report, or why it failed. */
export type Indexed = IndexReport | { id: string; error: string };

/** The event that answers step `n`. */
export const indexedEvent = (n: number) => `indexed-${n}`;

export class ReindexFlow extends WorkflowEntrypoint<ReindexParams> {
  async run(event: WorkflowEvent<ReindexParams>, step: WorkflowStep) {
    const wikis = event.payload.wikis ?? [];
    const job = event.instanceId;
    const reports: IndexReport[] = [];
    for (let n = 0; n < wikis.length; n++) {
      const wiki = wikis[n] as string;
      await step.do(`ask ${n}`, async () => {
        await this.env.server("requestIndex", job, n, wiki);
        return null;
      });
      const { payload } = await step.waitForEvent<Indexed>(`wait ${n}`, {
        type: indexedEvent(n),
        timeout: WAIT,
      });
      if ("error" in payload) throw new Error(`${payload.id}: ${payload.error}`);
      reports.push(payload);
      await step.do(`report ${n}`, async () => {
        const { id, added, updated, removed } = payload;
        await this.env.job?.log(`${id}: ${added} added, ${updated} updated, ${removed} removed`);
        await this.env.job?.progress({ done: n + 1, total: wikis.length });
        return null;
      });
    }
    return { wikis: reports };
  }
}
