# @statewalker/system.peers

Lets other machines of an HTTPeers mesh reach a runtime: its owner lists which peers may call it, and a peer not on the list gets a 404. It also gives hosts the HTTPeers transport (`./host`, over its library `./mesh`) and, opt-in, puts a browser tab on the mesh (`./browser`).

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.peers/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `expose` | Expose to a peer | admin |  |
| `unexpose` | Stop exposing to a peer | admin |  |
| `list` | Peers | read |  |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `runtime/peers` | workspace | any |  |
| `system.peers/peer-list` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `list`, `expose`, `unexpose`.
<!-- provides:end -->

- The runtime's `Peers` adapter (`@statewalker/core.sdk`): `admits(peer)`, true for a peer the list holds, or for any with `ANY_PEER` (`*`). The list is kept in the fragment's server part (its `./server` entry, built apart from the runtime half and paired with it by the host: `withServer`) and changed only by its commands, which forward to it through the `PeerList` gateway (`forward`, checked by `ServerOf<PeerListApi>`; the commands are `via(PeerList, …)`): not a setting, which an editor could change, a profile could supply or an export could carry. A runtime without this fragment admits no peer: a peer's request is a 404 there.
- `Expose` and `Unexpose` (`{ peer }`) answer the list after; only an admin of the runtime may run them, and a peer id with whitespace inside is refused as `invalid-input` (spaces around it are trimmed). They reach the list through the fragment's own `PeerList` adapter, as their caller. `ListPeers` needs read access.
- Being on the list only lets the peer in: its request still needs a token the runtime accepts, the owner's grant narrowed to that peer (`check if peer("…")`).
- `./host`: `servePlatform({ link, issuer, edge })` and `peersFetch({ link, membership })` from `@statewalker/system.peers/mesh`: a host serves its edge to the mesh, and a peer reaches an exposed runtime at `/peers/<peerId>/runtimes/<user>/<name>/…`. Only the HTTP routes under the runtime's prefix cross; the WebSockets never do. `platformDispatch` and `peerCallFetch` are the same over any transport (a libp2p node: `@statewalker/system.peers/mesh/libp2p`'s `servePlatformOnNode`). `workerEdge({ fetch, secret })` is the edge to serve for a Worker host (workerd, CellB, the browser's), whose `fetch(request, env)` takes no proven peer: it attests the peer in each request with the Worker's gateway key (`@statewalker/core.sdk/access/peer`).
- `./browser` (opt-in): `joinBrowserMesh({ fetch, secret, config })` puts the tab on an HTTPeers mesh. The worker runs a libp2p node of its own (WebSockets to the relays in `config.relayAddrs`, circuit relay between tabs; no WebRTC in a worker), serves the Worker's edge to the mesh's members with each request's peer attested under `secret`, and joins the realm's host mesh, which the Worker bundle reads (file-sync's `GitMesh`). `config`: `{ relayAddrs, privateKey (encodeKey's bytes, base64), issuer, membership, dev? }` (`dev` dials a plain `ws://` relay on the loopback). An application's `web/cellb-host.ts` passes it as `@statewalker/core.host.browser`'s `serveBrowserHost({ onStart })`; a page that does not import it carries no libp2p.

### `./mesh`: the edge across a peer mesh

A host serves its edge to the members of its mesh, and a peer's fetch reaches another peer's runtimes at `/peers/<peerId>/runtimes/<user>/<name>/…`. It imports nothing of the fragment, so a host without the fragment's code can use it.

- `servePlatform({ link, issuer, edge })`: serves `edge(request, peer)` to the peers on `link` whose mesh (`issuer`, the hub's peer id) admits them, with the peer the transport proved; it resolves to a function that stops serving.
- `peersFetch({ link, membership })`: a fetch for this peer, where `/peers/<peerId>/<path>` is a call to that peer carrying `membership` (this peer's mesh token); any other path is a 404 `{ error: { code: "not-found", message } }`.
- `platformDispatch({ issuer, edge })`: the same membership check and edge as a `FetchHandler`, for any transport. A request the mesh refuses is answered in the platform's error envelope, `{ error: { code, message, data: { reason } } }`, the code its status's (`unauthenticated` 401, `forbidden` 403); the edge's own answers pass unchanged; `peerCallFetch({ call, membership })`: `peersFetch` over any transport's `call(peerId, request)`.
- The host's mesh: `joinHostMesh({ self, fetch })`, `hostMesh()` and `meshOverPeersFetch(self, peersFetch)`. There is one per realm, kept on `globalThis` under a registered symbol, so a Worker bundle that CellB imports into the host's realm (a tab's worker) sees the mesh its host's script joined. Fragments read it (org.statewalker.file-sync's `GitMesh`).
- `./mesh/libp2p`: `servePlatformOnNode({ node, issuer, edge })` serves the platform on a libp2p node (httpeers-libp2p's `servePeer`, relayed peers too); its `call` reaches other peers through `peerCallFetch`. A host that runs a node (a tab's worker over a relay, a Node process over TCP) is on the mesh with it. It re-exports `peerCallFetch` and `platformDispatch`.

## Requires

- `@statewalker/core.sdk` (the fragment format, the `Peers` token). It requires no other fragment.
- `@statewalker/core.sdk/access/peer`, for `./host`'s `workerEdge`.
- `@statewalker/httpeers-core`, `@statewalker/httpeers-bridge` (fetch over a peer link) and `@statewalker/httpeers-access` (the mesh's membership rules), for `./mesh`; `@statewalker/httpeers-libp2p` for `./mesh/libp2p`, and with `@libp2p/websockets` and `@libp2p/circuit-relay-v2` for `./browser`.
- An edge to serve: `@statewalker/core.host/edge`'s `edge` in process, or a Worker host's through `workerEdge`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import runtime from "@statewalker/system.peers";
import { Expose, ListPeers } from "@statewalker/system.peers/api";
import { server } from "@statewalker/system.peers/server";

// its runtime half and its server part are built apart: the host (or the catalog) pairs them
const peers = withServer(runtime, server);
const app = await testApplication([peers], { owner: "alice" });
await app.run(Expose, { peer: "bob-laptop" }); // ["bob-laptop"]
await app.run(ListPeers); // ["bob-laptop"]
await app.call("share", "bob", "editor");
await app.runAs("bob", Expose, { peer: "*" }); // throws: only an admin may expose
```

An application includes it by listing `system.peers` in `Application.fragments`, or the owner installs it into a runtime. The host serves its edge over HTTPeers with `servePlatform` from `@statewalker/system.peers/host`; the peer calls `peersFetch(...)("/peers/<host>/runtimes/alice/files/api/run")` with the owner's grant, `attenuate(ownerToken, 'check if peer("bob-laptop");')`.

The transport alone:

```ts
import { peersFetch, servePlatform } from "@statewalker/system.peers/mesh";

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

## Test

- `tests/peers.test.ts`: the fragment and its commands under its id, each with its title, its output and descriptions; the adapter admits no peer until one is exposed to, then that one, or any with `*`; a peer id with whitespace inside (or over 200 characters) refused as `invalid-input`, and only an admin exposing; `./host` is the transport.
- `tests/attested-order.test.ts`, on a test application: the attestation only says who the peer is: a validly attested peer the runtime does not admit is refused (404), and an admitted one still holds only the grant made for it (another machine's, or a write, 403).
- `tests/worker-edge.test.ts`: a member's call reaches a Worker's runtime as the peer HTTPeers proved; a plain request cannot claim one.
- `tests/browser.test.ts`: two tabs' nodes, run in Node over a real circuit relay on the loopback; one's call reaches the other's Worker as the peer libp2p proved.
- `tests/mesh/peers.test.ts`: over paired links, a member reaches the edge as its proven peer, a stranger is refused with a 401, other paths are 404.
- `tests/mesh/refusals.test.ts`: every refusal (a path that is not a peer's, the mesh's own) is the platform's `{ error: { code, message, data? } }` with the code of its status, and the edge's own failures pass unchanged.
- `tests/mesh/libp2p.test.ts`: two libp2p nodes over TCP; a member reaches the edge as the peer libp2p proved, a stranger does not.
- `tests/mesh/host-mesh.test.ts`: a host joins the mesh and leaves it, another copy of the module sees the same one, and leaving a mesh someone else joined since changes nothing.

The whole path runs in `apps/files/tests/peers.test.ts`. All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
