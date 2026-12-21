// The peers fragment (statewalker/statewalker-root#834), in the fragment declaration API (ADR
// fragment-declaration-api): a runtime with it installed is reachable by the peers its list
// admits (`*`: every member of the mesh), over HTTPeers, at `/peers/<peerId>/runtimes/<user>/
// <name>/…`; one without it by none. It provides the runtime's `Peers` adapter; the host's
// transport is `./host` (@statewalker/core.edge-peers).
// The list is kept in the fragment's own instance, written only by its admin commands: never a
// setting, which an editor could change, a profile could supply, or an export carry over.
// A peer's request still needs a token the runtime's authorizer accepts: the owner's grant,
// narrowed to that peer (`check if peer("…")`).

import {
  adapter,
  command,
  defineFragment,
  defineServer,
  Peers,
  type PeersApi,
} from "@statewalker/core.kernel";
import { ANY_PEER, Expose, ID, ListPeers, PeerList, type PeerListApi, Unexpose } from "./api.js";

const KEY = "peers";

const server = defineServer({
  list: ({ kv }) => kv.get<string[]>(KEY) ?? [],
  expose: ({ kv }, peer: string) => {
    const list = kv.get<string[]>(KEY) ?? [];
    if (list.includes(peer)) return list;
    const next = [...list, peer];
    kv.put(KEY, next);
    return next;
  },
  unexpose: ({ kv }, peer: string) => {
    const next = (kv.get<string[]>(KEY) ?? []).filter((p) => p !== peer);
    kv.put(KEY, next);
    return next;
  },
});

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Peers",
  server,
  contributes: () => [
    // the runtime's admission of a peer, before any caller: the runtime's own check
    adapter<PeersApi, typeof server>(Peers, (f) => ({
      admits: async (peer: string) => {
        const list = await f.asRuntime().server.list();
        return list.includes(ANY_PEER) || list.includes(peer);
      },
    })),
    // the list, as the caller (an admin, for the commands that change it)
    adapter<PeerListApi, typeof server>(PeerList, ({ server }) => ({
      list: () => server.list(),
      expose: (peer) => server.expose(peer),
      unexpose: (peer) => server.unexpose(peer),
    })),
    // the input's schema refuses a peer id with whitespace inside; spaces around it go
    command(Expose, async (ctx, { peer }) => ctx.get(PeerList).expose(peer.trim())),
    command(Unexpose, async (ctx, { peer }) => ctx.get(PeerList).unexpose(peer.trim())),
    command(ListPeers, async (ctx) => ctx.get(PeerList).list()),
  ],
});
