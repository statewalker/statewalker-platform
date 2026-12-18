# @statewalker/system.peers

The peers core fragment (id `system.peers`): which peers of an HTTPeers mesh may reach a runtime, and the host's HTTPeers transport (`./host`, its library `@statewalker/core.edge-peers`).

## Provides

- The runtime's `Peers` adapter (per workspace, `@statewalker/core.kernel`): `admits(peer)`, true for a peer its list holds, or for any with `*`. The list is kept in the fragment's own instance and changed only by its admin commands: not a setting, which an editor could change, a profile could supply or an export could carry. A runtime without this fragment admits no peer: a peer's request is a 404 there.
- The commands `system.peers/expose` and `system.peers/unexpose` (`{ peer }`, admin; the list after) and `system.peers/list` (read).
- `./api`: `ID`, `ANY_PEER`, the command tokens `Expose`, `Unexpose`, `ListPeers`.
- `./host`: `servePlatform({ link, issuer, edge })` and `peersFetch({ link, membership })` from `@statewalker/core.edge-peers`: a host serves its edge to the mesh, and a peer reaches an exposed runtime at `/peers/<peerId>/runtimes/<user>/<name>/…`. Only the HTTP routes under the runtime's prefix cross; the WebSockets never do (`@statewalker/core.edge`). `platformDispatch` and `peerCallFetch` are the same over any transport (a libp2p node: `@statewalker/core.edge-peers/libp2p`'s `servePlatformOnNode`). `workerEdge({ fetch, secret })` is the edge to serve for a Worker host (workerd, CellB, the browser's), whose `fetch(request, env)` takes no proven peer: it attests the peer in each request with the Worker's gateway key (`@statewalker/core.edge/peer`), statewalker-platform#369.
- `./browser` (statewalker-platform#369, opt-in): `joinBrowserMesh({ fetch, secret, config })` puts the tab on an HTTPeers mesh. The worker runs a libp2p node of its own (WebSockets to the relays in `config.relayAddrs`, circuit relay between tabs; no WebRTC in a worker), serves the Worker's edge to the mesh's members (`config.issuer`, the hub; @statewalker/core.edge-peers' `servePlatformOnNode`) with each request's peer attested under `secret` (@statewalker/core.edge/peer), and joins the realm's host mesh, which the Worker bundle reads (file-sync's `GitMesh`); calls to a peer it has no connection to go through a relay's circuit. `config`: `{ relayAddrs, privateKey (encodeKey's bytes, base64), issuer, membership, dev? }` (`dev` dials a plain `ws://` relay on the loopback). An application's `web/cellb-host.ts` passes it as @statewalker/core.host.browser's `serveBrowserHost({ onStart })`; a page that does not import it carries no libp2p.

## Requires

- `@statewalker/core.kernel` (the fragment format, the `Peers` and `Settings` tokens).
- `@statewalker/core.edge-peers` and `@statewalker/core.edge` (`./peer`), for `./host` and `./browser`; for `./browser`, `@statewalker/httpeers-libp2p`, `@libp2p/websockets`, `@libp2p/circuit-relay-v2`.

## Use

The owner installs it and exposes the runtime to a peer, then grants that peer a token narrowed to it:

```ts
await rt("install", "system.peers");
await run(Expose, { peer: "bob-laptop" });
const grant = attenuate(ownerToken, 'check if peer("bob-laptop");');
```

The host serves its edge over HTTPeers with `servePlatform` from `@statewalker/system.peers/host`; the peer calls `peersFetch(...)("/peers/<host>/runtimes/alice/files/api/run")` with the grant.

## Test

`tests/browser.test.ts`: two tabs' nodes over a real circuit relay on the loopback; one's call reaches the other's Worker as the peer libp2p proved. `tests/attested-order.test.ts`: the attestation only says who the peer is: a validly attested peer the runtime does not admit is refused (404), and an admitted one still holds only the grant made for it (another machine's, or a write, 403). `tests/worker-edge.test.ts`: a member's call reaches a Worker's runtime as its proven peer, a plain request cannot claim one. `tests/peers.test.ts`: the adapter admits no peer until one is exposed to, then that one or any with `*`; the commands; `./host` is the transport. The whole path runs in `apps/files/tests/peers.test.ts`. `pnpm test`.
