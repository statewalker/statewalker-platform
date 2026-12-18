// The wiki fragment's server half: the snapshots (saved answers and reports), kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep, and which
// resources a caller may read (`access.check`). The wikis' index is the search fragment's
// (statewalker/statewalker-root#862).

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Answer, Snapshot, SnapshotInfo } from "./api.js";

const snapshotKey = (user: string, id: string) => `snapshot/${user}/${id}`;

export const server = defineServer({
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
  snapshot: async ({ kv, access }, user: string, id: string): Promise<Snapshot> => {
    const found = kv.get<Snapshot>(snapshotKey(user, id));
    if (!found) throw new Error(`No snapshot "${id}"`);
    const uris = [...new Set(found.answers.flatMap((a) => a.citations.map((c) => c.uri)))];
    const allowed = await access.check(uris);
    const readable = (a: Answer) => a.citations.every((c) => allowed[c.uri] !== "hidden");
    return { ...found, answers: found.answers.filter(readable) };
  },
  deleteSnapshot: ({ kv }, user: string, id: string): void => {
    if (!kv.get(snapshotKey(user, id))) throw new Error(`No snapshot "${id}"`);
    kv.delete(snapshotKey(user, id));
  },
});

export type Link = FragmentLink<typeof server>;
