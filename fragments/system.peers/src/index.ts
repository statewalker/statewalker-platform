// The peers fragment (statewalker/statewalker-root#834): a runtime with it installed is reachable
// by the peers its setting `system.peers/peers` lists (`*`: every member of the mesh), over
// HTTPeers, at `/peers/<peerId>/runtimes/<user>/<name>/…`; one without it by none. It provides
// the runtime's `Peers` adapter; the host's transport is `./host` (@statewalker/core.edge-peers).
// A peer's request still needs a token the runtime's authorizer accepts: the owner's grant,
// narrowed to that peer (`check if peer("…")`).

import {
  command,
  defineFragment,
  Peers,
  provide,
  Settings,
  type Workspace,
} from "@statewalker/core.kernel";
import { ANY_PEER, Expose, ID, ListPeers, PEERS_SETTING, Unexpose } from "./api.js";

const defaults = { peers: [] as string[] };

/** The list as the workspace's settings hold it. */
async function listOf(workspace: Workspace): Promise<string[]> {
  const value = await workspace.require(Settings).get(PEERS_SETTING);
  return Array.isArray(value) ? value.filter((p): p is string => typeof p === "string") : [];
}

function peerOf(args: { peer?: unknown }): string {
  const peer = typeof args?.peer === "string" ? args.peer.trim() : "";
  if (!peer || /\s/.test(peer)) throw new Error(`Not a peer id: "${String(args?.peer)}"`);
  return peer;
}

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Peers",
  settings: defaults,
  requires: [Settings],
  contributes: () => [
    provide(Peers, {
      level: "workspace",
      create: (ws) => ({
        admits: async (peer: string) => {
          const list = await listOf(ws as Workspace);
          return list.includes(ANY_PEER) || list.includes(peer);
        },
      }),
    }),
    command(Expose, async ({ workspace }, args) => {
      const peer = peerOf(args);
      const list = await listOf(workspace);
      if (list.includes(peer)) return list;
      const next = [...list, peer];
      await workspace.require(Settings).set(PEERS_SETTING, next, "workspace");
      return next;
    }),
    command(Unexpose, async ({ workspace }, args) => {
      const peer = peerOf(args);
      const next = (await listOf(workspace)).filter((p) => p !== peer);
      await workspace.require(Settings).set(PEERS_SETTING, next, "workspace");
      return next;
    }),
    command(ListPeers, async ({ workspace }) => listOf(workspace)),
  ],
});
