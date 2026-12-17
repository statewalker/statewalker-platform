// A real mesh on Node for the tests (sandclaw's peershare.share `./node` and mesh-harness): a
// relay, the Sharer's node and Guests' members over TCP, WebSockets, circuits and WebRTC, and
// memory stand-ins for this browser's IndexedDB.

import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { circuitRelayServer, circuitRelayTransport } from "@libp2p/circuit-relay-v2";
import { generateKeyPair } from "@libp2p/crypto/keys";
import { identify } from "@libp2p/identify";
import { tcp } from "@libp2p/tcp";
import { webRTC } from "@libp2p/webrtc";
import { webSockets } from "@libp2p/websockets";
import { memoryStorage } from "@statewalker/httpeers-hub";
import { hubRelayService, membershipGater } from "@statewalker/httpeers-libp2p";
import { createLibp2p } from "libp2p";
import type {
  GuestIdentity,
  GuestStore,
  KeyStore,
  MeshInit,
  MeshPlatform,
  PeerKey,
} from "../../client/mesh/types.js";

const transports = () => [webSockets(), circuitRelayTransport(), webRTC(), tcp()];
const listen = ["/ip4/127.0.0.1/tcp/0", "/p2p-circuit", "/webrtc"];

export const nodeMeshPlatform: MeshPlatform = {
  createSharerNode: ({ privateKey, isMember }) =>
    createLibp2p({
      privateKey,
      addresses: { listen },
      transports: transports(),
      connectionEncrypters: [noise()],
      streamMuxers: [yamux()],
      connectionGater: { denyDialMultiaddr: async () => false, ...membershipGater(isMember) },
      services: { identify: identify(), relay: hubRelayService() },
    }),
  member: {
    createNode: ({ privateKey }: { privateKey?: PeerKey }) =>
      createLibp2p({
        ...(privateKey != null ? { privateKey } : {}),
        addresses: { listen },
        transports: transports(),
        connectionEncrypters: [noise()],
        streamMuxers: [yamux()],
        connectionGater: { denyDialMultiaddr: async () => false },
        services: { identify: identify() },
      }),
  },
};

export function memoryKeyStore(): KeyStore {
  let key: PeerKey | undefined;
  return {
    load: async () => key,
    save: async (k) => {
      key = k;
    },
    clear: async () => {
      key = undefined;
    },
  };
}

export function memoryGuestStore(): GuestStore & { current(): GuestIdentity | undefined } {
  let identity: GuestIdentity | undefined;
  return {
    current: () => identity,
    load: async () => identity,
    save: async (i) => {
      identity = i;
    },
    clear: async () => {
      identity = undefined;
    },
  };
}

export async function startRelay(): Promise<{ addr: string; stop(): Promise<void> }> {
  const node = await createLibp2p({
    privateKey: await generateKeyPair("Ed25519"),
    addresses: { listen: ["/ip4/127.0.0.1/tcp/0/ws"] },
    transports: [webSockets()],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()],
    // Every test peer dials from 127.0.0.1.
    connectionManager: { inboundConnectionThreshold: 1000, maxIncomingPendingConnections: 1000 },
    services: {
      identify: identify(),
      relay: circuitRelayServer({
        reservations: {
          // libp2p's default is 15; one test file starts more peers than that.
          maxReservations: 1000,
          applyDefaultLimit: true,
          defaultDataLimit: 1n << 30n,
          defaultDurationLimit: 6 * 3600_000,
        },
      }),
    },
  });
  const addr = node
    .getMultiaddrs()
    .map(String)
    .find((a) => a.includes("/ws/"));
  if (addr == null) throw new Error("relay has no ws address");
  return {
    addr,
    stop: async () => {
      await node.stop();
    },
  };
}

export const INVITE_PAGE = "http://localhost:8795/";

/** One browser's worth of mesh state: keys and hub storage, kept across "reloads". */
export function meshFor(relayAddr: string): MeshInit {
  return {
    platform: nodeMeshPlatform,
    relayAddrs: [relayAddr],
    invitePage: INVITE_PAGE,
    sharerKey: memoryKeyStore(),
    hubStorage: memoryStorage(),
    guestStore: memoryGuestStore(),
  };
}
