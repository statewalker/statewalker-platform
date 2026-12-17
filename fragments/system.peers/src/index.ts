// The peers fragment (statewalker/statewalker-root#834): a runtime with it installed is reachable
// by the peers its list admits (`*`: every member of the mesh), over HTTPeers, at
// `/peers/<peerId>/runtimes/<user>/<name>/…`; one without it by none. It provides the runtime's
// `Peers` adapter; the host's transport is `./host` (@statewalker/core.edge-peers).
// The list is kept in the fragment's own instance, written only by its admin commands: never a
// setting, which an editor could change, a profile could supply, or an export carry over.
// A peer's request still needs a token the runtime's authorizer accepts: the owner's grant,
// narrowed to that peer (`check if peer("…")`).

import { command, defineFragment, defineServer, Peers, provide } from "@statewalker/core.kernel";
import { ANY_PEER, Expose, ID, ListPeers, Unexpose } from "./api.js";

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

function peerOf(args: { peer?: unknown }): string {
  const peer = typeof args?.peer === "string" ? args.peer.trim() : "";
  if (!peer || /\s/.test(peer)) throw new Error(`Not a peer id: "${String(args?.peer)}"`);
  return peer;
}

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Peers",
  server,
  contributes: (f) => [
    provide(Peers, {
      level: "workspace",
      create: () => ({
        admits: async (peer: string) => {
          const list = await f.server.list();
          return list.includes(ANY_PEER) || list.includes(peer);
        },
      }),
    }),
    command(Expose, async (_, args) => f.server.expose(peerOf(args))),
    command(Unexpose, async (_, args) => f.server.unexpose(peerOf(args))),
    command(ListPeers, async () => f.server.list()),
  ],
});
