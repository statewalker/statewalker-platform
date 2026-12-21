// The peers fragment's server part (its Durable Object), its package's `./server` entry, built
// and loaded apart from the runtime half: the list of the peers that may reach this runtime,
// kept in its storage, never a setting (an editor could change one, a profile supply one, an
// export carry one over).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import type { PeerListApi } from "./api.js";

const KEY = "peers";

const methods = {
  list: ({ kv }): string[] => kv.get<string[]>(KEY) ?? [],
  expose: ({ kv }, peer: string): string[] => {
    const list = kv.get<string[]>(KEY) ?? [];
    if (list.includes(peer)) return list;
    const next = [...list, peer];
    kv.put(KEY, next);
    return next;
  },
  unexpose: ({ kv }, peer: string): string[] => {
    const next = (kv.get<string[]>(KEY) ?? []).filter((p) => p !== peer);
    kv.put(KEY, next);
    return next;
  },
} satisfies ServerOf<PeerListApi>; // the gateway's methods, each with its context

export const server = defineServer(methods);
