// The platform on a libp2p node (statewalker/statewalker-platform#369): a host that runs a node of
// its own (a browser tab's worker over a relay, a Node process over TCP) serves the platform's
// edge to the mesh's members on it, and reaches other peers through it. The peer the edge is told
// is the one libp2p proved (its key); HTTPeers' membership check comes first, as for a link.

import { type Peer, servePeer } from "@statewalker/httpeers-libp2p";
import { platformDispatch } from "./peers.js";

export { peerCallFetch, platformDispatch } from "./peers.js";

type Libp2pNode = Parameters<typeof servePeer>[0]["node"];

/** Serves `edge` on `node` to the mesh's members (`issuer`, the hub's peer id); the returned
 * peer's `call` reaches other peers (`peerCallFetch`). */
export function servePlatformOnNode({
  node,
  issuer,
  edge,
  serveOnLimitedConnection = true,
  callOnLimitedConnection = true,
}: {
  node: Libp2pNode;
  issuer: string;
  edge: (request: Request, peer: string) => Promise<Response>;
  /** Serve peers that reach this node over a relay's limited connection (a tab behind NAT). */
  serveOnLimitedConnection?: boolean;
  /** Call peers reached over a relay's limited connection (two tabs, each behind a relay). */
  callOnLimitedConnection?: boolean;
}): Promise<Peer> {
  const dispatch = platformDispatch({ issuer, edge });
  return servePeer({
    node,
    mounts: { match: () => dispatch },
    serveOnLimitedConnection,
    callOnLimitedConnection: () => callOnLimitedConnection,
  });
}
