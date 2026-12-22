// A peer on a Worker host (statewalker/statewalker-platform#369): a Worker's `fetch(request, env)`
// takes no proven peer, so the host's mesh server (system.peers' `servePlatform`, which proves the
// peer by its HTTPeers membership) attests it in the request it hands the Worker: the peer's id,
// an expiry and an HMAC of them, the method and the path under the gateway's secret key, which
// only the host and its Worker hold. The edge takes the peer from a valid attestation only; it
// strips the header from every request, and refuses (401) one it cannot verify, so a request from
// outside cannot claim a peer.

import { attestPeer, PEER_HEADER } from "@statewalker/core.sdk/access/peer";
import { hex, issueToken } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { edge } from "../../src/edge/index.js";
import type { Env } from "../../src/index.js";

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

// Domain separation (statewalker/statewalker-root#861's requirements for #369): the gateway key
// also signs the platform's tokens, so what an attestation signs starts with its own context
// (`statewalker-peer-attestation/v1`): nothing signed for another purpose verifies as one, and an
// attestation is good for nothing else.

/** An HMAC of `text` under `key`, hex: what a signature for another purpose could be. */
async function hmacHex(key: string, text: string) {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

test("a signature made for anything else is no attestation: a token's, or the same fields without the context", async () => {
  const { env, secret, token } = setup();
  const expires = Date.now() + 30_000;
  const fields = `peer-bob\n${expires}\nPOST\n/runtimes/alice/files/api/run`;
  for (const sig of [
    // the gateway key's other signatures: a session token, whole or its last block's signature
    token,
    token.split(".").pop() ?? "",
    // the attestation's own fields signed without its context, under the key or its derivation
    await hmacHex(secret, fields),
    await hmacHex(`statewalker-peer:${secret}`, fields),
  ]) {
    const res = await edge(run(token, { [PEER_HEADER]: `peer-bob;${expires};${sig}` }), env);
    expect(res.status, sig.slice(0, 12)).toBe(401);
  }
});

test("an attestation is no token: its value as a bearer token is refused", async () => {
  const { env, secret, token } = setup();
  const signed = await attestPeer(run(token), "peer-bob", secret);
  const value = signed.headers.get(PEER_HEADER) ?? "";
  const res = await edge(
    new Request("http://worker/runtimes/alice/files/api/run", {
      method: "POST",
      headers: { authorization: `Bearer ${value}` },
      body: JSON.stringify({ args: [] }),
    }),
    env,
  );
  expect(res.status).toBe(401);
});

test("an attestation is bound to the query too: the same header with another query is refused", async () => {
  const { env, secret, token } = setup();
  const path = "/runtimes/alice/files/fragments/org.x/repo/info/refs";
  const signed = await attestPeer(
    new Request(`http://worker${path}?service=git-upload-pack`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    "peer-bob",
    secret,
  );
  const value = signed.headers.get(PEER_HEADER) ?? "";
  for (const query of ["?service=git-receive-pack", "", "?service=git-upload-pack&x=1"]) {
    const moved = new Request(`http://worker${path}${query}`, {
      headers: { authorization: `Bearer ${token}`, [PEER_HEADER]: value },
    });
    expect((await edge(moved, env)).status, query).toBe(401);
  }
  // and to the peer it names: another peer id with the same signature is refused
  const [, expires, sig] = value.split(";");
  const other = new Request(`http://worker${path}?service=git-upload-pack`, {
    headers: { authorization: `Bearer ${token}`, [PEER_HEADER]: `peer-eve;${expires};${sig}` },
  });
  expect((await edge(other, env)).status).toBe(401);
});
