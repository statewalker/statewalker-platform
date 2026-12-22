// The platform across HTTPeers with a stub edge: a member's call reaches the edge with the peer
// the transport proved; a stranger is refused before it.

import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { expect, test } from "vitest";
import { peersFetch, servePlatform } from "../../src/mesh/index.js";

test("a member reaches the edge as its proven peer; a stranger does not; other paths are 404", async () => {
  const hub = await generateSigner();
  const seen: { path: string; peer: string }[] = [];
  const edge = async (request: Request, peer: string) => {
    seen.push({ path: new URL(request.url).pathname, peer });
    return Response.json({ ok: true });
  };
  const [hostLink, bobLink] = pairedLinks("host", "bob");
  const stop = await servePlatform({ link: hostLink, issuer: hub.mesh, edge });
  const membership = await mintToken({ signer: hub, sub: "bob", roles: ["member"], ttlMs: 60_000 });
  const bob = peersFetch({ link: bobLink, membership });

  const res = await bob(
    new Request("http://local/peers/host/api/runtime/run", { method: "POST", body: "{}" }),
  );
  expect(res.status).toBe(200);
  expect(seen).toEqual([{ path: "/api/runtime/run", peer: "bob" }]);

  expect((await bob(new Request("http://local/elsewhere"))).status).toBe(404);

  const [hostLink2, strangerLink] = pairedLinks("host-2", "stranger");
  const stop2 = await servePlatform({ link: hostLink2, issuer: hub.mesh, edge });
  const stranger = peersFetch({ link: strangerLink });
  const refused = await stranger(
    new Request("http://local/peers/host-2/api/runtime/run", { method: "POST", body: "{}" }),
  );
  expect(refused.status).toBe(401);
  expect(seen).toHaveLength(1);
  await stop();
  await stop2();
});
