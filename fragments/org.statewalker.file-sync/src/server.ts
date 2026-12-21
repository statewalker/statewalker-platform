// The file-sync fragment's server half (its instance): the shares this runtime made and the
// projects it joined. A share keeps only its grant's hash, to tell its grant from any other; a
// join keeps its grant, which its sync sends to the sharer. Neither leaves the runtime: the
// commands answer without the grants, and no view holds one. Each change of either announces
// `SyncChanged`, and the Sync views reload.

import { changed, defineServer, type Remote } from "@statewalker/core.kernel";
import { type Joined, type Share, SyncChanged } from "./api.js";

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
  putShare: ({ kv, emit }, share: StoredShare) => {
    const next = [...(kv.get<StoredShare[]>(SHARES) ?? []).filter((s) => s.id !== share.id), share];
    kv.put(SHARES, next);
    emit(changed(SyncChanged, {}));
    return next;
  },
  removeShare: ({ kv, emit }, id: string) => {
    const next = (kv.get<StoredShare[]>(SHARES) ?? []).filter((s) => s.id !== id);
    kv.put(SHARES, next);
    emit(changed(SyncChanged, {}));
    return next;
  },
  joins: ({ kv }) => kv.get<StoredJoin[]>(JOINS) ?? [],
  putJoin: ({ kv, emit }, join: StoredJoin) => {
    const next = [
      ...(kv.get<StoredJoin[]>(JOINS) ?? []).filter((j) => j.project !== join.project),
      join,
    ];
    kv.put(JOINS, next);
    emit(changed(SyncChanged, {}));
    return next;
  },
  removeJoin: ({ kv, emit }, project: string) => {
    const next = (kv.get<StoredJoin[]>(JOINS) ?? []).filter((j) => j.project !== project);
    kv.put(JOINS, next);
    emit(changed(SyncChanged, {}));
    return next;
  },
});

/** The server part, as an adapter's factory reaches it. */
export type Server = Remote<typeof server>;
