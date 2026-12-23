// The wiki fragment's server part (its Durable Object), its package's `./server` entry, built and
// loaded apart from the runtime half: the snapshots (saved answers and reports), kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep, and which
// resources a caller may read (`access.check`). The wikis' index is the search fragment's
// (statewalker/statewalker-root#862). It starts the background re-index jobs and carries their
// steps to the runtime half and back (workflow.ts, background.ts; statewalker-platform#323).

import { defineServer, failed, type ServerOf, workflowOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import {
  type Answer,
  REINDEX_FLOW,
  type ReindexParams,
  type Snapshot,
  type SnapshotInfo,
  type WikiStoreApi,
} from "./api.js";
import type { IndexRequest } from "./events.js";
import { type Indexed, indexedEvent, ReindexFlow } from "./workflow.js";

/** Its stored state: each member's snapshots (`snapshot/<user>/<id>`; the answers as the
 * contract's commands checked them), and the sequence their ids come from (`snapshots/next`). */
const state = {
  snapshot: s.map(
    s.json<Snapshot>({
      type: "object",
      properties: { id: { type: "string" }, title: { type: "string" }, at: { type: "number" } },
      required: ["id", "kind", "title", "at", "answers"],
    }),
  ),
  snapshots: s.map(s.integer({ default: 0 })),
};

const methods = {
  // ---- the background re-index (workflow.ts): the runtime half starts it as the runtime's own
  // work; each step asks the runtime half through the instance, and its answer goes back to the
  // job as an event.
  /** Starts a re-index job of `params.wikis` (as the call's principal: the runtime, called with
   * no caller): its id. */
  startReindex: async ({ jobs }, title: string, params: ReindexParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start(ReindexFlow, { title, params, resources: params.wikis });
  },
  /** A step of job `job` asks the runtime half to index `wiki`. */
  requestIndex: ({ emit }, job: string, step: number, wiki: string): void => {
    emit({ type: "index", job, step, wiki } satisfies IndexRequest);
  },
  /** The runtime half's answer to step `step` of job `job`. */
  indexed: async (ctx, job: string, step: number, report: Indexed): Promise<void> => {
    const instance = await workflowOf(ctx, ReindexFlow).get(job);
    await instance.sendEvent({ type: indexedEvent(step), payload: report });
  },
  /** Which of `uris` the caller may read. */
  visible: async ({ access }, uris: string[]): Promise<string[]> => {
    const allowed = await access.check(uris);
    return uris.filter((u) => allowed[u] !== "hidden");
  },
  // ---- snapshots: saved answers and reports, frozen, each its member's (`user`). On a read, an
  // answer that cites what the caller may no longer read is left out.
  saveSnapshot: (
    { state },
    user: string,
    kind: Snapshot["kind"],
    title: string,
    answers: Answer[],
  ) => {
    const at = Date.now();
    const n = state.map("snapshots").get("next") + 1;
    state.map("snapshots").put("next", n);
    const snapshot: Snapshot = { id: `a${n}`, kind, title, at, answers };
    state.map("snapshot").put(`${user}/${snapshot.id}`, snapshot);
    return { id: snapshot.id };
  },
  snapshots: ({ state }, user: string): SnapshotInfo[] =>
    state
      .map("snapshot")
      .list(`${user}/`)
      .map(([, v]) => v)
      .map(({ answers, ...info }) => ({ ...info, count: answers.length }))
      .sort((a, b) => b.at - a.at || Number(b.id.slice(1)) - Number(a.id.slice(1))),
  /** The declared error "no-snapshot", as data, for no such snapshot of `user`'s. */
  snapshot: async ({ state, access }, user: string, id: string) => {
    const found = state.map("snapshot").get(`${user}/${id}`);
    if (!found) return failed("no-snapshot", { id });
    const uris = [...new Set(found.answers.flatMap((a) => a.citations.map((c) => c.uri)))];
    const allowed = await access.check(uris);
    const readable = (a: Answer) => a.citations.every((c) => allowed[c.uri] !== "hidden");
    const answer: Snapshot = { ...found, answers: found.answers.filter(readable) };
    return answer;
  },
  /** Whether there was one to delete. */
  deleteSnapshot: ({ state }, user: string, id: string): boolean => {
    if (!state.map("snapshot").get(`${user}/${id}`)) return false;
    state.map("snapshot").delete(`${user}/${id}`);
    return true;
  },
} satisfies ServerOf<WikiStoreApi, typeof state>; // the gateway's methods, each with its context

// the background re-index, a job per batch of changed wikis (statewalker-platform#323)
export const server = defineServer(methods, {
  state,
  workflows: { [REINDEX_FLOW]: ReindexFlow },
});
