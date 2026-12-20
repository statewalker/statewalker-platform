// The host's side of system.peers: the HTTPeers transport, its library
// @statewalker/core.edge-peers. A host serves its edge to the mesh (`servePlatform` over a link,
// `servePlatformOnNode` on a libp2p node: `@statewalker/core.edge-peers/libp2p`), and a peer reaches
// another's runtimes at `/peers/<peerId>/runtimes/<user>/<name>/…` (`peersFetch`, `peerCallFetch`);
// each runtime then decides, through this fragment's `Peers`, whether that peer may reach it.
//
// A Worker host (workerd, CellB, the browser's) serves its Worker's `fetch(request, env)`, which
// takes no proven peer: `workerEdge` attests the peer in the request with the gateway's key the
// host and its Worker share (@statewalker/core.app-runtime/edge/peer), statewalker-platform#369.

import { attestPeer } from "@statewalker/core.app-runtime/edge/peer";

export {
  peerCallFetch,
  peersFetch,
  platformDispatch,
  servePlatform,
} from "@statewalker/core.edge-peers";

/** The edge `servePlatform` serves, for a Worker whose `fetch` takes no peer: each request the
 * mesh proved goes to `fetch` with its peer attested under `secret` (the Worker's
 * `AUTH_SECRET_KEY`). */
export function workerEdge({
  fetch,
  secret,
}: {
  fetch: (request: Request) => Promise<Response>;
  secret: string;
}): (request: Request, peer: string) => Promise<Response> {
  return async (request, peer) => fetch(await attestPeer(request, peer, secret));
}
