// The wiki fragment's server half: the snapshots (saved answers and reports), kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep, and which
// resources a caller may read (`access.check`). The wikis' index is the search fragment's
// (statewalker/statewalker-root#862). It starts the background re-index jobs and carries their
// steps to the runtime half and back (workflow.ts, background.ts; statewalker-platform#323).

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import {
  type Answer,
  REINDEX_FLOW,
  type ReindexParams,
  type Snapshot,
  type SnapshotInfo,
} from "./api.js";
import { type Indexed, indexedEvent, ReindexFlow } from "./workflow.js";

/** What the instance tells the runtime half: index wiki `wiki`, and answer step `step` of `job`. */
export interface IndexRequest {
  type: "index";
  job: string;
  step: number;
  wiki: string;
}

export const isIndexRequest = (e: unknown): e is IndexRequest =>
  (e as IndexRequest | undefined)?.type === "index" &&
  typeof (e as IndexRequest).job === "string" &&
  typeof (e as IndexRequest).wiki === "string";

const snapshotKey = (user: string, id: string) => `snapshot/${user}/${id}`;

export const server = defineServer(
  {
    // ---- the background re-index (workflow.ts): the runtime half starts it as the runtime's own
    // work; each step asks the runtime half through the instance, and its answer goes back to the
    // job as an event.
    /** Starts a re-index job of `params.wikis` (as the call's principal: the runtime, called with
     * no caller): its id. */
    startReindex: async ({ jobs }, title: string, params: ReindexParams): Promise<string> => {
      if (!jobs) throw new Error("This host runs no Workflows");
      return jobs.start(REINDEX_FLOW, { title, params });
    },
    /** A step of job `job` asks the runtime half to index `wiki`. */
    requestIndex: ({ emit }, job: string, step: number, wiki: string): void => {
      emit({ type: "index", job, step, wiki } satisfies IndexRequest);
    },
    /** The runtime half's answer to step `step` of job `job`. */
    indexed: async ({ workflows }, job: string, step: number, report: Indexed): Promise<void> => {
      const flow = workflows?.[REINDEX_FLOW];
      if (!flow) throw new Error("This host runs no Workflows");
      await (await flow.get(job)).sendEvent({ type: indexedEvent(step), payload: report });
    },
    /** Which of `uris` the caller may read. */
    visible: async ({ access }, uris: string[]): Promise<string[]> => {
      const allowed = await access.check(uris);
      return uris.filter((u) => allowed[u] !== "hidden");
    },
    // ---- snapshots: saved answers and reports, frozen, each its member's (`user`). On a read, an
    // answer that cites what the caller may no longer read is left out.
    saveSnapshot: (
      { kv },
      user: string,
      kind: Snapshot["kind"],
      title: string,
      answers: Answer[],
      at: number,
    ) => {
      const n = (kv.get<number>("snapshots/next") ?? 0) + 1;
      kv.put("snapshots/next", n);
      const snapshot: Snapshot = { id: `a${n}`, kind, title, at, answers };
      kv.put(snapshotKey(user, snapshot.id), snapshot);
      return { id: snapshot.id };
    },
    snapshots: ({ kv }, user: string): SnapshotInfo[] =>
      kv
        .list(`snapshot/${user}/`)
        .map(([, v]) => v as Snapshot)
        .map(({ answers, ...info }) => ({ ...info, count: answers.length }))
        .sort((a, b) => b.at - a.at || Number(b.id.slice(1)) - Number(a.id.slice(1))),
    /** Undefined for no such snapshot of `user`'s. */
    snapshot: async ({ kv, access }, user: string, id: string): Promise<Snapshot | undefined> => {
      const found = kv.get<Snapshot>(snapshotKey(user, id));
      if (!found) return undefined;
      const uris = [...new Set(found.answers.flatMap((a) => a.citations.map((c) => c.uri)))];
      const allowed = await access.check(uris);
      const readable = (a: Answer) => a.citations.every((c) => allowed[c.uri] !== "hidden");
      return { ...found, answers: found.answers.filter(readable) };
    },
    /** Whether there was one to delete. */
    deleteSnapshot: ({ kv }, user: string, id: string): boolean => {
      if (!kv.get(snapshotKey(user, id))) return false;
      kv.delete(snapshotKey(user, id));
      return true;
    },
  },
  // the background re-index, a job per batch of changed wikis (statewalker-platform#323)
  { workflows: { [REINDEX_FLOW]: ReindexFlow } },
);

export type Link = FragmentLink<typeof server>;
