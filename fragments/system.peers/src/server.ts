// The peers fragment's server part (its Durable Object), its package's `./server` entry, built
// and loaded apart from the runtime half: the list of the peers that may reach this runtime,
// kept in its storage, never a setting (an editor could change one, a profile supply one, an
// export carry one over).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import type { PeerListApi } from "./api.js";

/** Its stored state: the peers exposed to. */
const state = { peers: s.array(s.string(), { default: [] }) };

const methods = {
  list: ({ state }): string[] => state.get("peers"),
  expose: ({ state }, peer: string): string[] => {
    const list = state.get("peers");
    if (list.includes(peer)) return list;
    const next = [...list, peer];
    state.put("peers", next);
    return next;
  },
  unexpose: ({ state }, peer: string): string[] => {
    const next = state.get("peers").filter((p) => p !== peer);
    state.put("peers", next);
    return next;
  },
} satisfies ServerOf<PeerListApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
