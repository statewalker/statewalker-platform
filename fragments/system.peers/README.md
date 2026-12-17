# @statewalker/system.peers

The peers core fragment (id `system.peers`): which peers of an HTTPeers mesh may reach a runtime, and the host's HTTPeers transport (`./host`, its library `@statewalker/core.edge-peers`).

## Provides

- The runtime's `Peers` adapter (per workspace, `@statewalker/core.kernel`): `admits(peer)`, true for a peer its list holds, or for any with `*`. The list is kept in the fragment's own instance and changed only by its admin commands: not a setting, which an editor could change, a profile could supply or an export could carry. A runtime without this fragment admits no peer: a peer's request is a 404 there.
- The commands `system.peers/expose` and `system.peers/unexpose` (`{ peer }`, admin; the list after) and `system.peers/list` (read).
- `./api`: `ID`, `ANY_PEER`, the command tokens `Expose`, `Unexpose`, `ListPeers`.
- `./host`: `servePlatform({ link, issuer, edge })` and `peersFetch({ link, membership })` from `@statewalker/core.edge-peers`: a host serves its edge to the mesh, and a peer reaches an exposed runtime at `/peers/<peerId>/runtimes/<user>/<name>/…`. Only the HTTP routes under the runtime's prefix cross; the WebSockets never do (`@statewalker/core.edge`).

## Requires

- `@statewalker/core.kernel` (the fragment format, the `Peers` and `Settings` tokens).
- `@statewalker/core.edge-peers` (`./host`).

## Use

The owner installs it and exposes the runtime to a peer, then grants that peer a token narrowed to it:

```ts
await rt("install", "system.peers");
await run(Expose, { peer: "bob-laptop" });
const grant = attenuate(ownerToken, 'check if peer("bob-laptop");');
```

The host serves its edge over HTTPeers with `servePlatform` from `@statewalker/system.peers/host`; the peer calls `peersFetch(...)("/peers/<host>/runtimes/alice/files/api/run")` with the grant.

## Test

`tests/peers.test.ts`: the adapter admits no peer until one is exposed to, then that one or any with `*`; the commands; `./host` is the transport. The whole path runs in `apps/platform-model/test/peers.test.ts`. `pnpm test`.
