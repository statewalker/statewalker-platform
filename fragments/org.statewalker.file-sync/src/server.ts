// The file-sync fragment's server half (its instance): the shares this runtime made and the
// projects it joined. A share keeps only its grant's hash, to tell its grant from any other; a
// join keeps its grant, which its sync sends to the sharer. Neither leaves the runtime: the
// commands answer without the grants, and no view holds one. Each change of either announces
// `SyncChanged`, and the Sync views reload.

import { changed, defineServer, type Remote, type ServerContext } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type Joined, type Share, SyncChanged } from "./api.js";

export interface StoredShare extends Share {
  /** The SHA-256 of the grant made for it (hex). */
  grant: string;
}

export interface StoredJoin extends Joined {
  grant: string;
}

const StoredShareSchema = s.object({
  id: s.string(),
  project: s.string(),
  peer: s.string(),
  mode: s.enum(["read", "write"]),
  at: s.number(),
  grant: s.string(),
});
const StoredJoinSchema = s.object({
  project: s.string(),
  url: s.string(),
  peer: s.string(),
  at: s.number(),
  grant: s.string(),
});

/** Its stored state: the shares made and the projects joined. */
const state = {
  shares: s.array(StoredShareSchema, { default: [] }),
  joins: s.array(StoredJoinSchema, { default: [] }),
};
type Ctx = ServerContext<typeof state>;

export const server = defineServer(
  {
    shares: ({ state }: Ctx): StoredShare[] => state.get("shares"),
    putShare: ({ state, emit }: Ctx, share: StoredShare) => {
      const next = [...state.get("shares").filter((s) => s.id !== share.id), share];
      state.put("shares", next);
      emit(changed(SyncChanged, {}));
      return next;
    },
    removeShare: ({ state, emit }: Ctx, id: string) => {
      const next = state.get("shares").filter((s) => s.id !== id);
      state.put("shares", next);
      emit(changed(SyncChanged, {}));
      return next;
    },
    joins: ({ state }: Ctx): StoredJoin[] => state.get("joins"),
    putJoin: ({ state, emit }: Ctx, join: StoredJoin) => {
      const next = [...state.get("joins").filter((j) => j.project !== join.project), join];
      state.put("joins", next);
      emit(changed(SyncChanged, {}));
      return next;
    },
    removeJoin: ({ state, emit }: Ctx, project: string) => {
      const next = state.get("joins").filter((j) => j.project !== project);
      state.put("joins", next);
      emit(changed(SyncChanged, {}));
      return next;
    },
  },
  { state },
);

/** The server part, as an adapter's factory reaches it. */
export type Server = Remote<typeof server>;
