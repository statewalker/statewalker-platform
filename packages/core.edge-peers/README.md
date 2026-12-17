# @statewalker/core.edge-peers

The platform across HTTPeers: a host serves the edge to the mesh's members (membership checked by httpeers-access, the proven peer passed to the edge), and a peer's fetch reaches another peer's platform.

It is not in the core: an optional transport, the library of the `system.peers` fragment (statewalker/statewalker-root#834), whose `./host` re-exports it for the hosts. A runtime is there for a peer only when it has `system.peers` and its list admits that peer; over a peer only the HTTP routes under a runtime's prefix cross (`/peers/<peerId>/runtimes/<user>/<name>/…`), never the WebSockets (`@statewalker/core.edge`).

## Provides

- `servePlatform({ link, issuer, edge })`: serves `edge(request, peer)` to the peers on `link` whose mesh (`issuer`, the hub's peer id) admits them; it resolves to a function that stops serving.
- `peersFetch({ link, membership })`: a fetch for this peer, where `/peers/<peerId>/<path>` is a call to that peer carrying `membership` (this peer's mesh token); any other path is a 404.

## Requires

- `@statewalker/httpeers-core` and `@statewalker/httpeers-bridge` (fetch over a peer link).
- `@statewalker/httpeers-access` (the mesh's membership rules).
- An edge to serve, `@statewalker/core.edge`'s `edge` in practice.

## Use

A host calls `servePlatform({ link, issuer, edge: (request, peer) => edge(request, env, peer) })` (from `@statewalker/system.peers/host`); another peer reaches an exposed runtime with `peersFetch({ link, membership })("/peers/<host>/runtimes/<user>/<name>/api/<method>")`.

## Test

`tests/peers.test.ts`: a member reaches the edge as its proven peer, a stranger does not, other paths are 404. The whole path runs in `apps/platform-model/test/peers.test.ts`. `pnpm test`.
