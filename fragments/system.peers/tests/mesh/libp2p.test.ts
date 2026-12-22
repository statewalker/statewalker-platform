// The platform over a real libp2p mesh (statewalker/statewalker-platform#369): two libp2p nodes
// on this machine's loopback (TCP), one serving the platform's edge (`servePlatformOnNode`), the
// other reaching it (`peerCallFetch` over its own node's `call`). The peer the edge is told is the
// one libp2p proved (its key), and a node without the mesh's membership is refused before it.

import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { createNode, generateKey, peerIdOf } from "@statewalker/httpeers-libp2p";
import { nodeTransports } from "@statewalker/httpeers-libp2p/node";
import { afterEach, expect, test } from "vitest";
import { peerCallFetch, servePlatformOnNode } from "../../src/mesh/libp2p.js";

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
});

async function node() {
  const privateKey = await generateKey();
  const n = await createNode({
    privateKey,
    listen: ["/ip4/127.0.0.1/tcp/0"],
    transports: nodeTransports(),
  });
  stops.push(async () => {
    await n.stop();
  });
  return { node: n, peerId: peerIdOf(privateKey) };
}

test("a member reaches the edge over libp2p as the peer libp2p proved; a stranger does not", async () => {
  const hub = await generateSigner();
  const host = await node();
  const bob = await node();
  const stranger = await node();
  const seen: { path: string; peer: string }[] = [];
  const served = await servePlatformOnNode({
    node: host.node,
    issuer: hub.mesh,
    edge: async (request, peer) => {
      seen.push({ path: new URL(request.url).pathname, peer });
      return Response.json({ ok: true, peer });
    },
  });
  stops.push(served.stop);
  for (const n of [bob, stranger]) await n.node.dial(host.node.getMultiaddrs()[0] as never);

  const calls = async (n: typeof bob, membership?: string) => {
    const me = await servePlatformOnNode({
      node: n.node,
      issuer: hub.mesh,
      edge: async () => new Response("not this side", { status: 500 }),
    });
    stops.push(me.stop);
    return peerCallFetch({ call: me.call, ...(membership ? { membership } : {}) });
  };
  const membership = await mintToken({
    signer: hub,
    sub: bob.peerId,
    roles: ["member"],
    ttlMs: 60_000,
  });
  const asBob = await calls(bob, membership);
  const res = await asBob(
    new Request(`http://local/peers/${host.peerId}/runtimes/a/b/api/run`, {
      method: "POST",
      body: "{}",
    }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, peer: bob.peerId });
  expect(seen).toEqual([{ path: "/runtimes/a/b/api/run", peer: bob.peerId }]);

  // a membership minted for another peer id is worth nothing on this node
  const asStranger = await calls(stranger, membership);
  const refused = await asStranger(
    new Request(`http://local/peers/${host.peerId}/runtimes/a/b/api/run`, {
      method: "POST",
      body: "{}",
    }),
  );
  expect(refused.status).toBe(401);
  expect(seen).toHaveLength(1);
  // only /peers/<id>/… goes anywhere
  expect((await asBob(new Request("http://local/elsewhere"))).status).toBe(404);
}, 30_000);
