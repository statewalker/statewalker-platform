// The host's side of system.peers: the HTTPeers transport, its library
// @statewalker/core.edge-peers. A host serves its edge to the mesh (`servePlatform`), and a peer
// reaches another's runtimes at `/peers/<peerId>/runtimes/<user>/<name>/…` (`peersFetch`); each
// runtime then decides, through this fragment's `Peers`, whether that peer may reach it.

export { peersFetch, servePlatform } from "@statewalker/core.edge-peers";
