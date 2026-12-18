# @statewalker/system.peers

The peers core fragment (id `system.peers`): which peers of an HTTPeers mesh may reach a runtime, and the host's HTTPeers transport (`./host`, its library `@statewalker/core.edge-peers`).

## Provides

- The runtime's `Peers` adapter (per workspace, `@statewalker/core.kernel`): `admits(peer)`, true for a peer its list holds, or for any with `*`. The list is kept in the fragment's own instance and changed only by its admin commands: not a setting, which an editor could change, a profile could supply or an export could carry. A runtime without this fragment admits no peer: a peer's request is a 404 there.
- The commands `system.peers/expose` and `system.peers/unexpose` (`{ peer }`, admin; the list after) and `system.peers/list` (read).
- `./api`: `ID`, `ANY_PEER`, the command tokens `Expose`, `Unexpose`, `ListPeers`.
- `./host`: `servePlatform({ link, issuer, edge })` and `peersFetch({ link, membership })` from `@statewalker/core.edge-peers`: a host serves its edge to the mesh, and a peer reaches an exposed runtime at `/peers/<peerId>/runtimes/<user>/<name>/…`. Only the HTTP routes under the runtime's prefix cross; the WebSockets never do (`@statewalker/core.edge`). `platformDispatch` and `peerCallFetch` are the same over any transport (a libp2p node: `@statewalker/core.edge-peers/libp2p`'s `servePlatformOnNode`). `workerEdge({ fetch, secret })` is the edge to serve for a Worker host (workerd, CellB, the browser's), whose `fetch(request, env)` takes no proven peer: it attests the peer in each request with the Worker's gateway key (`@statewalker/core.edge/peer`), statewalker-platform#369.

## Requires

- `@statewalker/core.kernel` (the fragment format, the `Peers` and `Settings` tokens).
- `@statewalker/core.edge-peers` and `@statewalker/core.edge` (`./peer`), for `./host`.

## Use

The owner installs it and exposes the runtime to a peer, then grants that peer a token narrowed to it:

```ts
await rt("install", "system.peers");
await run(Expose, { peer: "bob-laptop" });
const grant = attenuate(ownerToken, 'check if peer("bob-laptop");');
```

The host serves its edge over HTTPeers with `servePlatform` from `@statewalker/system.peers/host`; the peer calls `peersFetch(...)("/peers/<host>/runtimes/alice/files/api/run")` with the grant.

## Test

`tests/worker-edge.test.ts`: a member's call reaches a Worker's runtime as its proven peer, a plain request cannot claim one. `tests/peers.test.ts`: the adapter admits no peer until one is exposed to, then that one or any with `*`; the commands; `./host` is the transport. The whole path runs in `apps/files/tests/peers.test.ts`. `pnpm test`.
