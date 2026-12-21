// The browser host on an HTTPeers mesh (statewalker/statewalker-platform#369). The tab's Dedicated
// Worker runs a libp2p node of its own (WebSockets to a relay, circuit relay to reach and be
// reached; no WebRTC in a worker), serves its Worker's edge to the mesh's members with the peer
// libp2p proved attested in each request (the Worker's `fetch(request, env)` takes no peer;
// @statewalker/core.app-runtime/edge/peer), and joins the realm's host mesh (@statewalker/core.edge-peers),
// which the Worker bundle CellB imported into this worker reads (org.statewalker.file-sync's
// `GitMesh`). Opt-in: an application's `web/cellb-host.ts` imports it and passes it to
// @statewalker/core.host.browser's `serveBrowserHost({ onStart })`, so a page that does not join a
// mesh carries no libp2p. Part of system.peers' host transport, beside `./host`.

import { circuitRelayTransport } from "@libp2p/circuit-relay-v2";
import { webSockets } from "@libp2p/websockets";
import { attestPeer } from "@statewalker/core.app-runtime/edge/peer";
import { type HostMesh, joinHostMesh, meshOverPeersFetch } from "@statewalker/core.edge-peers";
import { peerCallFetch, servePlatformOnNode } from "@statewalker/core.edge-peers/libp2p";
import {
  createNode,
  decodeKey,
  dialRelay,
  peerIdOf,
  waitForCircuitReservation,
} from "@statewalker/httpeers-libp2p";

/** Where this tab is on a mesh: what a host hands it (a dev runner's JSON, an invite later). */
export interface BrowserMeshConfig {
  /** The relays' multiaddrs (`/dns4/…/wss/p2p/…`; `/ip4/127.0.0.1/…/ws/…` with `dev`). */
  relayAddrs: string[];
  /** This peer's Ed25519 key, `encodeKey`'s bytes as base64. */
  privateKey: string;
  /** The mesh: its hub's peer id, which signs memberships. */
  issuer: string;
  /** This peer's membership token, minted by the hub for its peer id. */
  membership: string;
  /** Lets the node dial a plain `ws://` relay on the loopback (a developer's machine, CI). */
  dev?: boolean;
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/**
 * Starts this tab's node, serves `fetch` (the Worker's) to the mesh with each request's peer
 * attested under `secret` (its `AUTH_SECRET_KEY`), and, unless `register` is false, joins the
 * realm's host mesh. Returns the mesh link and the function that stops it all.
 */
export async function joinBrowserMesh({
  fetch,
  secret,
  config,
  register = true,
}: {
  fetch: (request: Request) => Promise<Response>;
  secret: string;
  config: BrowserMeshConfig;
  register?: boolean;
}): Promise<{ mesh: HostMesh; stop: () => Promise<void> }> {
  const privateKey = decodeKey(fromBase64(config.privateKey));
  const self = peerIdOf(privateKey);
  const node = await createNode({
    privateKey,
    listen: ["/p2p-circuit"],
    transports: [webSockets(), circuitRelayTransport()],
    ...(config.dev ? { connectionGater: { denyDialMultiaddr: async () => false } } : {}),
  });
  for (const addr of config.relayAddrs) await dialRelay(node, addr);
  await waitForCircuitReservation(node);
  const peer = await servePlatformOnNode({
    node,
    issuer: config.issuer,
    edge: async (request, from) => fetch(await attestPeer(request, from, secret)),
  });
  /** A call to `to`, through a relay's circuit when this node has no connection to it yet. */
  const call = async (to: string, request: Request) => {
    const connected = node.getConnections().some((c) => c.remotePeer.toString() === to);
    if (!connected) {
      let reached = false;
      for (const relay of config.relayAddrs) {
        try {
          await dialRelay(node, `${relay}/p2p-circuit/p2p/${to}`);
          reached = true;
          break;
        } catch {
          // the next relay
        }
      }
      if (!reached) return new Response(`Peer ${to} is not reachable`, { status: 502 });
    }
    return peer.call(to, request);
  };
  const mesh = meshOverPeersFetch(self, peerCallFetch({ call, membership: config.membership }));
  const leave = register ? joinHostMesh(mesh) : () => {};
  return {
    mesh,
    stop: async () => {
      leave();
      await peer.stop();
      await node.stop();
    },
  };
}
