# @statewalker/core.edge-peers

Reaching an app runtime on another machine over HTTPeers: a host serves its edge to the members of its mesh, and a peer's fetch reaches another peer's runtimes at `/peers/<peerId>/runtimes/<user>/<name>/…`. It is the transport library behind the optional `system.peers` fragment.

## Provides

- `servePlatform({ link, issuer, edge })`: serves `edge(request, peer)` to the peers on `link` whose mesh (`issuer`, the hub's peer id) admits them, with the peer the transport proved; it resolves to a function that stops serving.
- `peersFetch({ link, membership })`: a fetch for this peer, where `/peers/<peerId>/<path>` is a call to that peer carrying `membership` (this peer's mesh token); any other path is a 404 `{ error: { code: "not-found", message } }`.
- `platformDispatch({ issuer, edge })`: the same membership check and edge as a `FetchHandler`, for any transport. A request the mesh refuses is answered in the platform's error envelope, `{ error: { code, message, data: { reason } } }`, the code its status's (`unauthenticated` 401, `forbidden` 403); the edge's own answers pass unchanged; `peerCallFetch({ call, membership })`: `peersFetch` over any transport's `call(peerId, request)`.
- The host's mesh: `joinHostMesh({ self, fetch })`, `hostMesh()` and `meshOverPeersFetch(self, peersFetch)`. There is one per realm, kept on `globalThis` under a registered symbol, so a Worker bundle that CellB imports into the host's realm (a tab's worker) sees the mesh its host's script joined. Fragments read it (org.statewalker.file-sync's `GitMesh`).
- `./libp2p`: `servePlatformOnNode({ node, issuer, edge })` serves the platform on a libp2p node (httpeers-libp2p's `servePeer`, relayed peers too); its `call` reaches other peers through `peerCallFetch`. A host that runs a node (a tab's worker over a relay, a Node process over TCP) is on the mesh with it. It re-exports `peerCallFetch` and `platformDispatch`.

A runtime is there for a peer only when it has `system.peers` and that fragment's list admits the peer. Over a peer only the HTTP routes under a runtime's prefix cross, never the WebSockets (`@statewalker/core.app-runtime/edge`).

## Requires

- `@statewalker/httpeers-core` and `@statewalker/httpeers-bridge`: fetch over a peer link.
- `@statewalker/httpeers-access`: the mesh's membership rules.
- `@statewalker/httpeers-libp2p`: the libp2p transport of `./libp2p`.
- An edge to serve: `@statewalker/core.app-runtime/edge`'s `edge` in practice (`system.peers/host`'s `workerEdge` for a Worker host).

## Use

```ts
import { peersFetch, servePlatform } from "@statewalker/core.edge-peers";

// the host: its edge, for the mesh's members, with the peer they proved
const stop = await servePlatform({
  link: hostLink,
  issuer: hub.mesh,
  edge: (request, peer) => edge(request, env, peer),
});

// another peer, with its membership token
const bob = peersFetch({ link: bobLink, membership });
await bob(new Request("http://local/peers/host/runtimes/alice/files/api/run", { method: "POST", body }));
```

Hosts usually reach these through `@statewalker/system.peers/host`, which re-exports them.

## Test

Node only, `pnpm test`:

- `tests/peers.test.ts`: over paired links, a member reaches the edge as its proven peer, a stranger is refused with a 401, other paths are 404.
- `tests/refusals.test.ts`: every refusal (a path that is not a peer's, the mesh's own) is the platform's `{ error: { code, message, data? } }` with the code of its status, and the edge's own failures pass unchanged.
- `tests/libp2p.test.ts`: two libp2p nodes over TCP; a member reaches the edge as the peer libp2p proved, a stranger does not.
- `tests/host-mesh.test.ts`: a host joins the mesh and leaves it, another copy of the module sees the same one, and leaving a mesh someone else joined since changes nothing.

The whole path runs in `apps/files/tests/peers.test.ts`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Edge**, layer 3 of 8: the edge across a peer mesh: HTTPeers.

- Builds on: nothing.
- Used by: [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`system.peers`](../../fragments/system.peers).
<!-- layer:end -->
