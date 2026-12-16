// The edge without a host: routes, the gateway's token check and the dev issuer, against an Env
// whose runtime namespace records what reaches it.

import { hex, issueToken } from "@statewalker/core.access";
import type { Env } from "@statewalker/core.app-runtime";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { edge } from "../src/index.js";

function setup(extra: Partial<Env> = {}) {
  const keys = generateKeypair();
  const calls: { name: string; method: string; args: unknown[] }[] = [];
  const runtime = {
    getByName: (name: string) => ({
      call: async (method: string, args: unknown[]) => {
        calls.push({ name, method, args });
        // `entry(token, name, method, args, peer)`: answer the method it was asked for
        return { value: { method: args[2], args: args[3], peer: args[4] } };
      },
      fetch: async () => new Response("upgraded", { status: 200 }),
    }),
  };
  const env = {
    RUNTIME: runtime,
    FRAGMENT: runtime,
    PROFILE: runtime,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    ...extra,
  } as unknown as Env;
  const token = issueToken(hex(keys.secretKey), "alice");
  return { env, calls, token };
}

const post = (path: string, body: unknown, token?: string) =>
  new Request(`http://local${path}`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });

test("an unknown route is a 404", async () => {
  const { env } = setup();
  expect((await edge(post("/nowhere", {}), env)).status).toBe(404);
});

test("the API needs a token of this platform", async () => {
  const { env, calls } = setup();
  expect((await edge(post("/api/runtime/run", { name: "a/b" }), env)).status).toBe(401);
  const other = setup().token;
  expect((await edge(post("/api/runtime/run", { name: "a/b" }, other), env)).status).toBe(401);
  expect(calls).toEqual([]);
});

test("a public method goes to the runtime's entry, with the peer the transport proved", async () => {
  const { env, calls, token } = setup();
  const res = await edge(post("/api/runtime/run", { name: "a/b", args: ["x"] }, token), env, "p1");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { method: "run", args: ["x"], peer: "p1" } });
  expect(calls.map((c) => [c.name, c.method])).toEqual([["a/b", "entry"]]);
});

test("a method that is not public is a 404", async () => {
  const { env, token } = setup();
  expect((await edge(post("/api/runtime/purge", { name: "a/b" }, token), env)).status).toBe(404);
});

test("dev-login only when AUTH_DEV is 1; debug routes only when DEBUG_API is 1", async () => {
  expect((await edge(post("/auth/dev-login", { user: "bob" }), setup().env)).status).toBe(404);
  const dev = await edge(post("/auth/dev-login", { user: "bob" }), setup({ AUTH_DEV: "1" }).env);
  expect(dev.status).toBe(200);
  expect(typeof ((await dev.json()) as { token: string }).token).toBe("string");
  expect((await edge(post("/debug/runtime/list", { name: "a/b" }), setup().env)).status).toBe(404);
  const dbg = await edge(
    post("/debug/runtime/list", { name: "a/b" }),
    setup({ DEBUG_API: "1" }).env,
  );
  expect(dbg.status).toBe(200);
});

test("no WebSocket across peers", async () => {
  const { env, token } = setup();
  const ws = new Request(`http://local/ws/runtime/a%2Fb?token=${token}`);
  expect((await edge(ws, env, "p1")).status).toBe(404);
});

test("MCP: tools/list goes through the runtime's entry", async () => {
  const { env, calls, token } = setup();
  const res = await edge(
    post("/mcp/a/b", { jsonrpc: "2.0", id: 1, method: "tools/list" }, token),
    env,
  );
  expect(res.status).toBe(200);
  expect(calls[0]?.name).toBe("a/b");
});
