// A peer on a Worker host (statewalker/statewalker-platform#369): a Worker's `fetch(request, env)`
// takes no proven peer, so the host's mesh server (system.peers' `servePlatform`, which proves the
// peer by its HTTPeers membership) attests it in the request it hands the Worker: the peer's id,
// an expiry and an HMAC of them, the method and the path under the gateway's secret key, which
// only the host and its Worker hold. The edge takes the peer from a valid attestation only; it
// strips the header from every request, and refuses (401) one it cannot verify, so a request from
// outside cannot claim a peer.

import { hex, issueToken } from "@statewalker/core.access";
import type { Env } from "@statewalker/core.app-runtime";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { edge } from "../src/index.js";
import { attestPeer, PEER_HEADER } from "../src/peer.js";

function setup() {
  const keys = generateKeypair();
  const seen: unknown[][] = [];
  const runtime = {
    getByName: (name: string) => ({
      call: async (method: string, args: unknown[]) => {
        seen.push([name, method, ...args]);
        return { value: { method: args[2], peer: args[4] ?? null } };
      },
      fetch: async () => new Response("upgraded"),
    }),
  };
  const secret = hex(keys.secretKey);
  const env = {
    RUNTIME: runtime,
    FRAGMENT: runtime,
    PROFILE: runtime,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: secret,
  } as unknown as Env;
  return { env, secret, token: issueToken(secret, "alice"), seen };
}

const run = (
  token: string,
  headers: Record<string, string> = {},
  path = "/runtimes/alice/files/api/run",
) =>
  new Request(`http://worker${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify({ args: ["x"] }),
  });

test("a request the host attested reaches the runtime as its peer", async () => {
  const { env, secret, token } = setup();
  const res = await edge(await attestPeer(run(token), "peer-bob", secret), env);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { method: "run", peer: "peer-bob" } });
});

test("without an attestation there is no peer; a request cannot claim one", async () => {
  const { env, token } = setup();
  const plain = await edge(run(token), env);
  expect(await plain.json()).toEqual({ value: { method: "run", peer: null } });
  // a header written by hand, or signed with another key: refused, never a peer
  for (const value of ["peer-bob", `peer-bob;${Date.now() + 60_000};00`]) {
    const res = await edge(run(token, { [PEER_HEADER]: value }), env);
    expect(res.status, value).toBe(401);
  }
  const other = setup();
  const forged = await attestPeer(run(token), "peer-bob", other.secret);
  expect((await edge(forged, env)).status).toBe(401);
});

test("an attestation holds for its own method and path, until it expires", async () => {
  const { env, secret, token } = setup();
  const signed = await attestPeer(run(token), "peer-bob", secret);
  const value = signed.headers.get(PEER_HEADER) ?? "";
  // moved to another path, or another method: refused
  const moved = run(token, { [PEER_HEADER]: value }, "/runtimes/alice/other/api/run");
  expect((await edge(moved, env)).status).toBe(401);
  const get = new Request("http://worker/runtimes/alice/files/api/run", {
    headers: { authorization: `Bearer ${token}`, [PEER_HEADER]: value },
  });
  expect((await edge(get, env)).status).toBe(401);
  // expired
  const old = await attestPeer(run(token), "peer-bob", secret, -1);
  expect((await edge(old, env)).status).toBe(401);
  // a peer id with the separator, or empty: never signed
  await expect(attestPeer(run(token), "a;b", secret)).rejects.toThrow();
  await expect(attestPeer(run(token), "", secret)).rejects.toThrow();
});

test("the runtime never sees the header; an in-process peer wins over one", async () => {
  const { env, secret, token, seen } = setup();
  const signed = await attestPeer(run(token), "peer-bob", secret);
  const res = await edge(signed, env, "peer-carol");
  expect(await res.json()).toEqual({ value: { method: "run", peer: "peer-carol" } });
  expect(JSON.stringify(seen)).not.toContain(PEER_HEADER);
});

test("an attested peer is a peer everywhere: only a runtime's routes cross", async () => {
  const { env, secret, token } = setup();
  const login = new Request("http://worker/auth/dev-login", {
    method: "POST",
    body: JSON.stringify({ user: "x" }),
  });
  const res = await edge(await attestPeer(login, "peer-bob", secret), { ...env, AUTH_DEV: "1" });
  expect(res.status).toBe(404);
  expect(token).toBeTruthy();
});
