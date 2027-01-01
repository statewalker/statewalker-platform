// The wiki fragment's server part (its Durable Object), its package's `./server` entry, built and
// loaded apart from the runtime half: the snapshots (saved answers and reports), kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep, and which
// resources a caller may read (`access.check`). The wikis' index is the search fragment's
// (statewalker/statewalker-root#862).

import { defineServer, failed, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { Answer, Snapshot, SnapshotInfo, WikiStoreApi } from "./api.js";

/** What was removed and can still come back: how many of each member's, and for how long. */
const KEEP_REMOVED = 20;
const DAY = 24 * 60 * 60 * 1000;

const SnapshotState = s.json<Snapshot>({
  type: "object",
  properties: { id: { type: "string" }, title: { type: "string" }, at: { type: "number" } },
  required: ["id", "kind", "title", "at", "answers"],
});

/** Its stored state: each member's snapshots (`snapshot/<user>/<id>`; the answers as the
 * contract's commands checked them), the removed ones that can come back
 * (`removed/<user>/<id>`), and the sequence their ids come from (`snapshots/next`). */
const state = {
  snapshot: s.map(SnapshotState),
  removed: s.map(s.object({ snapshot: SnapshotState, gone: s.number() })),
  snapshots: s.map(s.integer({ default: 0 })),
};

type State = typeof state;

/** Lets go of what was removed a day ago, or before the newest ones; the alarm comes for the rest. */
const letGo = ({ state, alarm }: ServerContext<State>) => {
  const removed = state.map("removed");
  const count = new Map<string, number>();
  let first = Number.POSITIVE_INFINITY;
  for (const [key, { gone }] of removed.list().sort(([, a], [, b]) => b.gone - a.gone)) {
    const user = key.slice(0, key.lastIndexOf("/"));
    const n = (count.get(user) ?? 0) + 1;
    count.set(user, n);
    if (n > KEEP_REMOVED || gone <= Date.now() - DAY) removed.delete(key);
    else first = Math.min(first, gone);
  }
  if (Number.isFinite(first)) alarm.set(first + DAY);
};

const methods = {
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
  /** Takes it away; its title, or null when there is none. `restoreSnapshot` brings it back, within
   * a day. */
  deleteSnapshot: (ctx, user: string, id: string): string | null => {
    const { state } = ctx;
    const key = `${user}/${id}`;
    const snapshot = state.map("snapshot").get(key);
    if (!snapshot) return null;
    state.map("snapshot").delete(key);
    state.map("removed").put(key, { snapshot, gone: Date.now() });
    letGo(ctx);
    return snapshot.title;
  },
  /** Whether it could come back. */
  restoreSnapshot: ({ state }, user: string, id: string): boolean => {
    const key = `${user}/${id}`;
    const removed = state.map("removed").get(key);
    if (!removed) return false;
    state.map("removed").delete(key);
    state.map("snapshot").put(key, removed.snapshot);
    return true;
  },
  alarm: (ctx): void => letGo(ctx),
} satisfies ServerOf<WikiStoreApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
