// A Worker host on the mesh (statewalker/statewalker-platform#369): its Worker's
// `fetch(request, env)` takes no proven peer, so `workerEdge` attests the peer HTTPeers proved in
// the request it hands the Worker, with the gateway's key the host and its Worker share. Here the
// Worker is core.app-runtime/edge's `edge` over a runtime namespace that echoes the peer it was given.

import { hex, issueToken } from "@statewalker/core.app-runtime/access";
import { edge } from "@statewalker/core.app-runtime/edge";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { peersFetch, servePlatform, workerEdge } from "../src/host.js";

function worker() {
  const keys = generateKeypair();
  const ns = {
    getByName: () => ({
      call: async (_method: string, args: unknown[]) => ({ value: { peer: args[4] ?? null } }),
    }),
  };
  const env = {
    RUNTIME: ns,
    FRAGMENT: ns,
    PROFILE: ns,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
  } as never;
  return {
    secret: hex(keys.secretKey),
    token: issueToken(hex(keys.secretKey), "alice"),
    // the Worker's own fetch: no peer argument
    fetch: (request: Request) => edge(request, env),
  };
}

test("a member's call reaches a Worker's runtime as the peer HTTPeers proved", async () => {
  const w = worker();
  const hub = await generateSigner();
  const [hostLink, bobLink] = pairedLinks("host", "peer-bob");
  const stop = await servePlatform({
    link: hostLink,
    issuer: hub.mesh,
    edge: workerEdge({ fetch: w.fetch, secret: w.secret }),
  });
  const membership = await mintToken({
    signer: hub,
    sub: "peer-bob",
    roles: ["member"],
    ttlMs: 60_000,
  });
  const bob = peersFetch({ link: bobLink, membership });
  const res = await bob(
    new Request("http://local/peers/host/runtimes/alice/files/api/run", {
      method: "POST",
      headers: { authorization: `Bearer ${w.token}` },
      body: JSON.stringify({ args: [] }),
    }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { peer: "peer-bob" } });
  // the same Worker over plain HTTP: no peer, and no way to claim one
  const plain = await w.fetch(
    new Request("http://local/runtimes/alice/files/api/run", {
      method: "POST",
      headers: { authorization: `Bearer ${w.token}`, "x-statewalker-peer": "peer-bob" },
      body: JSON.stringify({ args: [] }),
    }),
  );
  expect(plain.status).toBe(401);
  await stop();
});
