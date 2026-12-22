// Every refusal on the peers' wire is the platform's envelope `{ error: { code, message, data? } }`
// (statewalker/statewalker-root#1006), the code its status's; the edge's own answers pass unchanged.

import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { expect, test } from "vitest";
import { peerCallFetch, peersFetch, servePlatform } from "../../src/mesh/index.js";

test("a path that is not a peer's is a not-found envelope", async () => {
  const fetch = peerCallFetch({ call: async () => new Response("unreachable") });
  const res = await fetch(new Request("http://local/elsewhere"));
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({
    error: { code: "not-found", message: "No route /elsewhere" },
  });
});

test("the mesh's refusal is an envelope with the code of its status", async () => {
  const hub = await generateSigner();
  const edge = async () => Response.json({ ok: true });
  const [hostLink, strangerLink] = pairedLinks("host", "stranger");
  const stop = await servePlatform({ link: hostLink, issuer: hub.mesh, edge });
  const stranger = peersFetch({ link: strangerLink });
  const res = await stranger(
    new Request("http://local/peers/host/api/runtime/run", { method: "POST", body: "{}" }),
  );
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({
    error: { code: "unauthenticated", message: "membership token required" },
  });
  await stop();
});

test("the edge's own failures reach the caller unchanged", async () => {
  const hub = await generateSigner();
  const envelope = { error: { code: "forbidden", message: "Not yours", data: { why: 1 } } };
  const edge = async () => Response.json(envelope, { status: 403 });
  const [hostLink, bobLink] = pairedLinks("host", "bob");
  const stop = await servePlatform({ link: hostLink, issuer: hub.mesh, edge });
  const membership = await mintToken({ signer: hub, sub: "bob", roles: ["member"], ttlMs: 60_000 });
  const bob = peersFetch({ link: bobLink, membership });
  const res = await bob(new Request("http://local/peers/host/api/runtime/run", { method: "POST" }));
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual(envelope);
  await stop();
});
