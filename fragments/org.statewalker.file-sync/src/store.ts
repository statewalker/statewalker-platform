// The file-sync fragment's own gateway to its server part (ADR fragment-declaration-api, point
// 2): what its commands and its view reach as `ctx.get(SyncStore)`. It never hands out a grant: a
// share's grant is hashed here, a join's is kept for the runtime's `GitMesh` alone (./mesh.ts
// reads the server part itself), and a serve command's caller, which is the grant, is told from
// any other here. Not in `./api`: no other fragment needs it.

import { adapter } from "@statewalker/core.kernel";
import { declare } from "@statewalker/core.kernel/schema";
import { ID, type Joined, type Share } from "./api.js";
import { sha256 } from "./bytes.js";
import type { Server, StoredJoin, StoredShare, server } from "./server.js";

export interface SyncStoreApi {
  /** The shares this runtime made, without their grants' hashes. */
  shares(): Promise<Share[]>;
  /** The share `id`, if the caller holds the very grant it was made with (a serve command's
   * caller is that grant); undefined otherwise. */
  granted(id: string): Promise<Share | undefined>;
  /** Keeps a share made with `grant` (its hash only); the shares. */
  addShare(share: Share, grant: string): Promise<Share[]>;
  /** Ends share `id`; the shares left. */
  removeShare(id: string): Promise<Share[]>;
  /** The projects joined, without their grants. */
  joined(): Promise<Joined[]>;
  /** Keeps a join and the grant its syncs send; the joins. */
  addJoin(join: Joined, grant: string): Promise<Joined[]>;
  /** Stops syncing `project`; the joins left. */
  removeJoin(project: string): Promise<Joined[]>;
}

export const SyncStore = declare(ID).adapter<SyncStoreApi>("store");

const shareOf = ({ grant: _, ...share }: StoredShare): Share => share;
const joinedOf = ({ grant: _, ...joined }: StoredJoin): Joined => joined;

/** The store over the server part `server`, for `caller`. */
export function store(server: Server, caller: string | undefined): SyncStoreApi {
  return {
    shares: async () => (await server.shares()).map(shareOf),
    granted: async (id) => {
      const share = (await server.shares()).find((s) => s.id === id);
      if (!share || !caller || (await sha256(caller)) !== share.grant) return undefined;
      return shareOf(share);
    },
    addShare: async (share, grant) =>
      (await server.putShare({ ...share, grant: await sha256(grant) })).map(shareOf),
    removeShare: async (id) => (await server.removeShare(id)).map(shareOf),
    joined: async () => (await server.joins()).map(joinedOf),
    addJoin: async (join, grant) => (await server.putJoin({ ...join, grant })).map(joinedOf),
    removeJoin: async (project) => (await server.removeJoin(project)).map(joinedOf),
  };
}

/** The store, as each caller reaches it: the server part as that caller. */
export const syncStore = () =>
  adapter<SyncStoreApi, typeof server>(SyncStore, (f) => store(f.server, f.caller));
