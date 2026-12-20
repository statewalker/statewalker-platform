// The browser host on an HTTPeers mesh (statewalker/statewalker-platform#369), its node as a tab's
// worker runs it (WebSockets to a relay, circuit relay between the tabs), here in Node against a
// real circuit relay on the loopback. Each "tab" serves a Worker's edge (core.app-runtime/edge's `edge` over a
// runtime namespace that echoes the peer it was given, without any peer argument): a call from
// one tab reaches the other's runtime as the peer libp2p proved, through the attestation.

import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { circuitRelayServer } from "@libp2p/circuit-relay-v2";
import { identify } from "@libp2p/identify";
import { webSockets } from "@libp2p/websockets";
import { hex, issueToken } from "@statewalker/core.app-runtime/access";
import { edge } from "@statewalker/core.app-runtime/edge";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { encodeKey, generateKey, peerIdOf } from "@statewalker/httpeers-libp2p";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { createLibp2p } from "libp2p";
import { afterEach, expect, test } from "vitest";
import { joinBrowserMesh } from "../src/browser.js";

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

async function relay() {
  const node = await createLibp2p({
    addresses: { listen: ["/ip4/127.0.0.1/tcp/0/ws"] },
    transports: [webSockets()],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()],
    services: { identify: identify(), relay: circuitRelayServer() },
  });
  stops.push(async () => {
    await node.stop();
  });
  const addr = node
    .getMultiaddrs()
    .map(String)
    .find((a) => a.includes("/ws/"));
  if (!addr) throw new Error("the relay has no ws address");
  return addr;
}

/** A tab: a Worker (the edge, no peer argument) and its gateway key. */
function worker() {
  const keys = generateKeypair();
  const ns = {
    getByName: () => ({
      call: async (_m: string, args: unknown[]) => ({ value: { peer: args[4] ?? null } }),
    }),
  };
  const env = {
    RUNTIME: ns,
    FRAGMENT: ns,
    PROFILE: ns,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
  } as never;
  const secret = hex(keys.secretKey);
  return { secret, token: issueToken(secret, "alice"), fetch: (r: Request) => edge(r, env) };
}

async function tab(relayAddr: string, hub: Awaited<ReturnType<typeof generateSigner>>) {
  const key = await generateKey();
  const peerId = peerIdOf(key);
  const w = worker();
  const membership = await mintToken({
    signer: hub,
    sub: peerId,
    roles: ["member"],
    ttlMs: 60_000,
  });
  const joined = await joinBrowserMesh({
    fetch: w.fetch,
    secret: w.secret,
    register: false,
    config: {
      relayAddrs: [relayAddr],
      privateKey: btoa(String.fromCharCode(...encodeKey(key))),
      issuer: hub.mesh,
      membership,
      dev: true,
    },
  });
  stops.push(joined.stop);
  return { ...w, peerId, mesh: joined.mesh };
}

test("one tab's call reaches the other's Worker as the peer libp2p proved, over the relay", async () => {
  const addr = await relay();
  const hub = await generateSigner();
  const alice = await tab(addr, hub);
  const bob = await tab(addr, hub);
  expect(bob.mesh.self).toBe(bob.peerId);
  const res = await bob.mesh.fetch(
    alice.peerId,
    new Request("http://x/runtimes/alice/files/api/run", {
      method: "POST",
      headers: { authorization: `Bearer ${alice.token}` },
      body: JSON.stringify({ args: [] }),
    }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { peer: bob.peerId } });
}, 60_000);
