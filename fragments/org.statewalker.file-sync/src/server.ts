// The file-sync fragment's server half (its instance): the shares this runtime made and the
// projects it joined. A share keeps only its grant's hash, to tell its grant from any other; a
// join keeps its grant, which its sync sends to the sharer. Neither leaves the runtime: the
// commands answer without the grants, and no view holds one.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Joined, Share } from "./api.js";

export interface StoredShare extends Share {
  /** The SHA-256 of the grant made for it (hex). */
  grant: string;
}

export interface StoredJoin extends Joined {
  grant: string;
}

const SHARES = "shares";
const JOINS = "joins";

export const server = defineServer({
  shares: ({ kv }) => kv.get<StoredShare[]>(SHARES) ?? [],
  putShare: ({ kv }, share: StoredShare) => {
    const next = [...(kv.get<StoredShare[]>(SHARES) ?? []).filter((s) => s.id !== share.id), share];
    kv.put(SHARES, next);
    return next;
  },
  removeShare: ({ kv }, id: string) => {
    const next = (kv.get<StoredShare[]>(SHARES) ?? []).filter((s) => s.id !== id);
    kv.put(SHARES, next);
    return next;
  },
  joins: ({ kv }) => kv.get<StoredJoin[]>(JOINS) ?? [],
  putJoin: ({ kv }, join: StoredJoin) => {
    const next = [
      ...(kv.get<StoredJoin[]>(JOINS) ?? []).filter((j) => j.project !== join.project),
      join,
    ];
    kv.put(JOINS, next);
    return next;
  },
  removeJoin: ({ kv }, project: string) => {
    const next = (kv.get<StoredJoin[]>(JOINS) ?? []).filter((j) => j.project !== project);
    kv.put(JOINS, next);
    return next;
  },
});

export type Link = FragmentLink<typeof server>;
