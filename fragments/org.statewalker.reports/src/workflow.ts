// Making a report as a job: one request of the model in a step, run in the app runtime as the one
// who asked (make.ts). What each step answers is kept by the host, so a job goes on after a
// restart, and the runtime keeps nothing of it.

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  type WorkflowStepConfig,
} from "@statewalker/core.sdk";
import type { Fact } from "@statewalker/fragment.sites/checked";
import type { MakeParams } from "./api.js";
import type { Draft, LeftOut } from "./shapes.js";

/** The documents, and the passages read in each request. */
export interface Begun {
  /** The fingerprint of the documents. */
  sources: string;
  documents: { uri: string; path: string }[];
  /** Per request, passages by their document's number and their own, from and up to. */
  batches: { document: number; from: number; to: number }[][];
  /** Documents, by why nothing (or not all) of them was read; `more`: only so many of a larger
   * collection were looked at. */
  left: { unread: number; notForAll: number; cut: number; more: number };
}
export interface Saved {
  uri: string;
  statements: number;
  leftOut: number;
}

/** The model may fail once and answer the next time; a host that stopped runs a step again. */
const AGAIN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "2 seconds", backoff: "exponential" },
};

/** Statements judged in one request. */
const CLAIMS = 12;

export class MakeFlow extends WorkflowEntrypoint<MakeParams> {
  async run(event: WorkflowEvent<MakeParams>, step: WorkflowStep): Promise<Saved> {
    const { runtime, job } = this.env;
    if (!runtime) throw new Error("A report is made by a job");
    const params = { ...event.payload };
    const call = <T>(name: string, method: string, ...args: unknown[]) =>
      step.do(name, AGAIN, async () => (await runtime(method, params, ...args)) as T) as Promise<T>;

    const begun = await call<Begun>("begin", "begin");
    const total = begun.batches.length + 2;
    const facts: Fact[] = [];
    const known = new Set<string>();
    for (const [n, batch] of begun.batches.entries()) {
      await job?.progress({ done: n, total });
      const found = await call<Fact[]>(`read ${n + 1}`, "read", {
        documents: begun.documents,
        batch,
        batches: begun.batches.length,
      });
      for (const fact of found)
        if (!known.has(fact.id)) {
          known.add(fact.id);
          facts.push(fact);
        }
    }
    await job?.progress({ done: total - 2, total });
    const draft = await call<Draft>("draft", "write", facts);
    await job?.progress({ done: total - 1, total });
    const failed: LeftOut[] = [...draft.failed];
    const refused = new Set(failed.map((f) => f.unit));
    const judged = draft.units.flatMap((_, i) => (refused.has(i) ? [] : [i]));
    for (let i = 0; i < judged.length; i += CLAIMS)
      failed.push(
        ...(await call<LeftOut[]>(`judge ${i / CLAIMS + 1}`, "check", {
          draft,
          facts,
          units: judged.slice(i, i + CLAIMS),
        })),
      );
    const saved = await call<Saved>("save", "save", { begun, draft, facts, failed });
    await job?.progress({ done: total, total });
    return saved;
  }
}
