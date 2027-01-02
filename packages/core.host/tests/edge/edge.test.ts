// The edge without a host: routes, the gateway's token check and the dev issuer, against an Env
// whose runtime namespace records what reaches it.

import {
  attenuate,
  authorize,
  hex,
  issueToken,
  revocationOf,
} from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { edge } from "../../src/edge/index.js";
import type { Env } from "../../src/index.js";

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

/** An MCP 2026-07-28 request: its version and capabilities in `_meta`, its method in headers. */
const mcpPost = (path: string, method: string, token?: string) =>
  new Request(`http://local${path}`, {
    method: "POST",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

test("an unknown route is a 404", async () => {
  const { env } = setup();
  expect((await edge(post("/nowhere", {}), env)).status).toBe(404);
});

test("a fragment instance has no route of its own: only under a runtime's prefix (statewalker/statewalker-root#736)", async () => {
  const { env, calls, token } = setup();
  const reached: string[] = [];
  const fragments = {
    getByName: (name: string) => {
      reached.push(name);
      return { call: async () => ({}), fetch: async () => new Response("ok") };
    },
  };
  const old = { ...env, FRAGMENT: fragments } as unknown as Env;
  for (const path of [
    "/fragments/org.x/list",
    "/fragment/org.x/list",
    "/org.x/list",
    "/ws/fragment/org.x",
    "/api/fragment/list",
  ])
    for (const method of ["GET", "POST"]) {
      const request = new Request(`http://local${path}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        ...(method === "GET" ? {} : { body: "{}" }),
      });
      expect((await edge(request, old)).status, `${method} ${path}`).toBe(404);
    }
  expect([reached, calls]).toEqual([[], []]);
  // under the prefix: the runtime's `forward`, never the instance itself
  await edge(get("/runtimes/alice/notes/fragments/org.x/list", token), old);
  expect(calls.map((c) => [c.name, c.method, c.args[2]])).toEqual([
    ["alice/notes", "entry", "forward"],
  ]);
  expect(reached).toEqual([]);
});

test("the API needs a token of this platform", async () => {
  const { env, calls } = setup();
  expect((await edge(post("/api/runtime/run", { name: "a/b" }), env)).status).toBe(401);
  const other = setup().token;
  expect((await edge(post("/api/runtime/run", { name: "a/b" }, other), env)).status).toBe(401);
  expect(calls).toEqual([]);
});

test("a public method goes to the runtime's entry (the old route)", async () => {
  const { env, calls, token } = setup();
  const res = await edge(post("/api/runtime/run", { name: "a/b", args: ["x"] }, token), env);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { method: "run", args: ["x"] } });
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
  const res = await edge(mcpPost("/mcp/a/b", "tools/list", token), env);
  expect(res.status).toBe(200);
  expect(calls[0]?.name).toBe("a/b");
});

// ---- one prefix: /runtimes/<user>/<name>/ (statewalker/statewalker-root#834) ----------------

const get = (path: string, token?: string) =>
  new Request(`http://local${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

test("prefix: a public method at api/<method>, the runtime named by the path", async () => {
  const { env, calls, token } = setup();
  const res = await edge(post("/runtimes/a/b/api/run", { args: ["x"] }, token), env, "p1");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ value: { method: "run", args: ["x"], peer: "p1" } });
  expect(calls.map((c) => [c.name, c.method])).toEqual([["a/b", "entry"]]);
  // the body cannot name another runtime
  await edge(post("/runtimes/a/b/api/run", { name: "c/d", args: [] }, token), env);
  expect(calls.at(-1)?.name).toBe("a/b");
  expect((await edge(post("/runtimes/a/b/api/purge", {}, token), env)).status).toBe(404);
});

test("prefix: attach is api/attach's alias", async () => {
  const { env, token } = setup();
  const res = await edge(post("/runtimes/a/b/attach", {}, token), env);
  expect(await res.json()).toEqual({ value: { method: "attach", args: [] } });
});

test("prefix: every route needs a token, checked once at the prefix", async () => {
  const { env, calls } = setup();
  const other = setup().token;
  for (const path of [
    "/runtimes/a/b/api/run",
    "/runtimes/a/b/attach",
    "/runtimes/a/b/content?uri=resource%3A%2F%2Fx",
    "/runtimes/a/b/ws/runtime",
    "/runtimes/a/b/mcp",
    "/runtimes/a/b/nowhere",
  ]) {
    expect((await edge(post(path, {}), env)).status, path).toBe(401);
    expect((await edge(post(path, {}, other), env)).status, path).toBe(401);
  }
  expect(calls).toEqual([]);
});

test("prefix: an unknown route under it is a 404, after the token", async () => {
  const { env, token } = setup();
  expect((await edge(post("/runtimes/a/b/nowhere", {}, token), env)).status).toBe(404);
  expect((await edge(post("/runtimes/a", {}, token), env)).status).toBe(404);
});

test("prefix: the content route reads through readContent", async () => {
  const { env, calls, token } = setup();
  const res = await edge(get("/runtimes/a/b/content?uri=resource%3A%2F%2Fn%2Fa.md", token), env);
  expect(calls).toEqual([
    {
      name: "a/b",
      method: "entry",
      args: [expect.any(String), "a/b", "readContent", ["resource://n/a.md"], undefined],
    },
  ]);
  // the stub answers no bytes: a 500 from the shape, but the call went where it should
  expect(res.status).toBeGreaterThanOrEqual(200);
});

test("the content route answers a range of a resource, and no more than it is asked", async () => {
  const { env, token } = setup();
  const all = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const asked: unknown[] = [];
  const call = async (_method: string, [, , , args]: unknown[]) => {
    const [, range] = args as [string, { start: number; length: number }?];
    asked.push(range);
    const bytes = range ? all.slice(range.start, range.start + range.length) : all;
    return { value: { bytes, mime: "video/mp4", ...(range ? { size: all.length } : {}) } };
  };
  const answering = { ...env, RUNTIME: { getByName: () => ({ call }) } } as unknown as typeof env;
  const ask = async (range: string) => {
    const request = get("/runtimes/a/b/content?uri=resource%3A%2F%2Fn%2Fa.mp4", token);
    request.headers.set("range", range);
    const res = await edge(request, answering);
    return [res.status, res.headers.get("content-range"), (await res.arrayBuffer()).byteLength];
  };
  expect(await ask("bytes=2-5")).toEqual([206, "bytes 2-5/10", 4]);
  expect(await ask("bytes=8-")).toEqual([206, "bytes 8-9/10", 2]);
  expect(await ask("bytes=10-")).toEqual([416, "bytes */10", 0]);
  // others are answered with the whole, as HTTP allows
  for (const other of ["bytes=-3", "bytes=5-2", "bytes=0-1,4-5", "lines=1-2"])
    expect(await ask(other)).toEqual([200, null, 10]);
  expect(asked.slice(0, 2)).toEqual([
    { start: 2, length: 4 },
    { start: 8, length: 4 * 1024 * 1024 },
  ]);
});

test("prefix: ws/<kind> is upgraded by the runtime's Durable Object; never across peers", async () => {
  const { env, token } = setup();
  const ws = get(`/runtimes/a/b/ws/runtime?token=${token}`);
  expect(await (await edge(ws, env)).text()).toBe("upgraded");
  expect((await edge(get(`/runtimes/a/b/ws/events?token=${token}`), env, "p1")).status).toBe(404);
});

test("prefix: mcp is the runtime's MCP server", async () => {
  const { env, calls, token } = setup();
  const res = await edge(mcpPost("/runtimes/a/b/mcp", "tools/list", token), env);
  expect(res.status).toBe(200);
  // the tools, and the card that names the server: asked together, so in either order
  expect(calls.map((c) => [c.name, c.method, c.args[2]]).sort()).toEqual([
    ["a/b", "entry", "card"],
    ["a/b", "entry", "tools"],
  ]);
});

test("the old routes stay, as aliases of the prefix's", async () => {
  const { env, calls, token } = setup();
  await edge(post("/api/runtime/attach", { name: "a/b" }, token), env);
  await edge(get("/api/runtime/content?name=a%2Fb&uri=resource%3A%2F%2Fx", token), env);
  const asked = () => calls.splice(0).map((c) => [c.name, c.args[2]]);
  expect(asked()).toEqual([
    ["a/b", "attach"],
    ["a/b", "readContent"],
  ]);
  await edge(mcpPost("/mcp/a/b", "tools/list", token), env);
  expect(asked().sort()).toEqual([
    ["a/b", "card"], // the MCP result names the server after the application
    ["a/b", "tools"],
  ]);
});

// ---- HTTP-exposed commands (statewalker/statewalker-root#834, step 2) ----------------------

test("commands/<id>: the body is the command's arguments, run through the entry", async () => {
  const { env, calls, token } = setup();
  const res = await edge(post("/runtimes/a/b/commands/org.x/do-it", { y: 2 }, token), env, "p1");
  expect(await res.json()).toEqual({
    value: { method: "httpCommand", args: ["org.x/do-it", { y: 2 }], peer: "p1" },
  });
  expect(calls[0]?.name).toBe("a/b");
  // an empty body is no arguments; a GET is no route
  const empty = new Request("http://local/runtimes/a/b/commands/org.x/do-it", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  expect(
    ((await (await edge(empty, env)).json()) as { value: { args: unknown[] } }).value.args,
  ).toEqual(["org.x/do-it", {}]);
  expect((await edge(get("/runtimes/a/b/commands/org.x/do-it", token), env)).status).toBe(404);
  expect((await edge(post("/runtimes/a/b/commands/org.x/do-it", {}), env)).status).toBe(401);
});

test("http/<fragment>/<path>: the route goes to the entry with the query and the body; the reply is the value", async () => {
  const { env, token } = setup();
  const res = await edge(
    new Request("http://local/runtimes/a/b/http/org.x/notes/a.md?n=1", {
      method: "PUT",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: "t" }),
    }),
    env,
  );
  expect(await res.json()).toEqual({
    method: "httpRoute",
    args: ["org.x", "PUT", "notes/a.md", { n: "1", text: "t" }],
  });
  // a body that is not a JSON object is a 400
  const bad = new Request("http://local/runtimes/a/b/http/org.x/notes", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: "[1]",
  });
  expect((await edge(bad, env)).status).toBe(400);
  expect((await edge(get("/runtimes/a/b/http/org.x", token), env)).status).toBe(404);
});

test("a refusal or a failure from the entry keeps its status, code and data on both routes", async () => {
  const { env, token } = setup();
  const answering = (reply: object) =>
    ({
      ...env,
      RUNTIME: {
        getByName: () => ({
          call: async () => reply,
          fetch: async () => new Response(null),
        }),
      },
    }) as unknown as typeof env;
  const failure = {
    status: 400,
    error: "Invalid arguments: id",
    failure: {
      code: "invalid-input",
      message: "Invalid arguments: id",
      data: { problems: [{ at: "/id", message: "Expected a string." }] },
    },
  };
  const envelope = { error: failure.failure };
  const a = await edge(post("/runtimes/a/b/commands/org.x/y", {}, token), answering(failure));
  expect([a.status, await a.json()]).toEqual([400, envelope]);
  const b = await edge(get("/runtimes/a/b/http/org.x/y", token), answering(failure));
  expect([b.status, await b.json()]).toEqual([400, envelope]);
  // a refusal with no code: the code of its status
  const c = await edge(
    post("/runtimes/a/b/commands/org.x/y", {}, token),
    answering({ status: 403, error: "Not yours" }),
  );
  expect([c.status, await c.json()]).toEqual([
    403,
    { error: { code: "forbidden", message: "Not yours" } },
  ]);
});

test("every failure of the edge is an envelope: an unknown route, no token, a thrown error", async () => {
  const { env, token } = setup();
  const none = await edge(post("/nowhere", {}), env);
  expect(await none.json()).toEqual({
    error: { code: "not-found", message: "No route POST /nowhere" },
  });
  const anonymous = await edge(post("/runtimes/a/b/api/describe", {}), env);
  expect(anonymous.status).toBe(401);
  expect((await anonymous.json()).error.code).toBe("unauthenticated");
  const throwing = {
    ...env,
    RUNTIME: {
      getByName: () => ({
        call: async () => {
          throw new Error("down");
        },
      }),
    },
  } as unknown as typeof env;
  const thrown = await edge(post("/runtimes/a/b/api/describe", {}, token), throwing);
  expect([thrown.status, await thrown.json()]).toEqual([
    500,
    { error: { code: "internal", message: "down" } },
  ]);
});

// ---- the forwarded fetch to a server half (statewalker/statewalker-root#834, step 3; #813) --

test("fragments/<id>/<path>: the request goes to the entry as data, never its token; the reply is the server's", async () => {
  const { env, token } = setup();
  const seen: unknown[][] = [];
  const answering = {
    ...env,
    RUNTIME: {
      getByName: () => ({
        call: async (_: string, args: unknown[]) => {
          seen.push(args);
          return {
            value: {
              status: 201,
              headers: { "content-type": "text/plain", "x-made": "yes" },
              body: new TextEncoder().encode("made"),
            },
          };
        },
        fetch: async () => new Response(null),
      }),
    },
  } as unknown as typeof env;
  const res = await edge(
    new Request("http://local/runtimes/a/b/fragments/org.x/files/a%20b.txt?v=2", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        cookie: "c=1",
        "content-type": "text/plain",
        "x-mine": "1",
      },
      body: "hello",
    }),
    answering,
    "p1",
  );
  expect(res.status).toBe(201);
  expect(res.headers.get("x-made")).toBe("yes");
  expect(await res.text()).toBe("made");
  const [, name, method, args, peer] = seen[0] as [string, string, string, unknown[], string];
  expect([name, method, peer]).toEqual(["a/b", "forward", "p1"]);
  const [fragment, request] = args as [string, Record<string, unknown>];
  expect(fragment).toBe("org.x");
  expect(request).toMatchObject({
    method: "POST",
    path: "files/a%20b.txt",
    query: { v: "2" },
    headers: { "content-type": "text/plain", "x-mine": "1" },
  });
  expect((request.headers as Record<string, string>).authorization).toBeUndefined();
  expect((request.headers as Record<string, string>).cookie).toBeUndefined();
  expect(new TextDecoder().decode(request.body as Uint8Array)).toBe("hello");
});

test("fragments/<id>: a null-body status (204, 205, 304) answered with a body drops the body (#317)", async () => {
  const { env, token } = setup();
  for (const status of [204, 205, 304]) {
    const answering = {
      ...env,
      RUNTIME: {
        getByName: () => ({
          call: async () => ({
            value: { status, headers: { etag: '"v1"' }, body: "ignored" },
          }),
          fetch: async () => new Response(null),
        }),
      },
    } as unknown as typeof env;
    const res = await edge(get("/runtimes/a/b/fragments/org.x/a.txt", token), answering);
    expect(res.status).toBe(status);
    expect(res.headers.get("etag")).toBe('"v1"');
    expect(await res.text()).toBe("");
  }
});

test("fragments/<id>: a GET has no body; a refusal keeps its status", async () => {
  const { env, calls, token } = setup();
  await edge(get("/runtimes/a/b/fragments/org.x", token), env);
  expect(calls[0]?.args[3]).toEqual(["org.x", { method: "GET", path: "", query: {}, headers: {} }]);
  expect((await edge(get("/runtimes/a/b/fragments/org.x"), env)).status).toBe(401);
});

// ---- discovery (statewalker/statewalker-root#834, step 4) ----------------------------------

test("<prefix>/.well-known/openapi.json is the runtime's openapi, through the entry", async () => {
  const { env, calls, token } = setup();
  const res = await edge(get("/runtimes/a/b/.well-known/openapi.json", token), env, "p1");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ method: "openapi", args: [], peer: "p1" });
  expect(calls[0]?.name).toBe("a/b");
  expect((await edge(get("/runtimes/a/b/.well-known/openapi.json"), env)).status).toBe(401);
});

test("/.well-known/host.json: the host's routes, filtered to the caller", async () => {
  const { env, token } = setup({ AUTH_DEV: "1" });
  type Host = {
    runtimes: { prefix: string; openapi: string; routes: string[] };
    auth: { scheme: string; devLogin?: string; signIn?: string };
    caller?: { user: string; teams: string[] };
  };
  const anonymous = (await (await edge(get("/.well-known/host.json"), env)).json()) as Host;
  expect(anonymous.runtimes.prefix).toBe("/runtimes/{user}/{name}");
  expect(anonymous.runtimes.openapi).toBe("/runtimes/{user}/{name}/.well-known/openapi.json");
  expect(anonymous.runtimes.routes).toContain("ws/{kind}");
  expect(anonymous.auth).toEqual({
    scheme: "bearer",
    devLogin: "/auth/dev-login",
    signIn: "/auth/sign-in",
  });
  expect(anonymous.caller).toBeUndefined();

  const signedIn = (await (await edge(get("/.well-known/host.json", token), env)).json()) as Host;
  expect(signedIn.caller).toEqual({ user: "alice", teams: [] });
  // a forged token is no caller, not an error
  const forged = await edge(get("/.well-known/host.json", setup().token), env);
  expect([forged.status, ((await forged.json()) as Host).caller]).toEqual([200, undefined]);
  // a peer sees what crosses peers: no WebSocket, no sign-in
  const peer = (await (await edge(get("/.well-known/host.json", token), env, "p1")).json()) as Host;
  expect(peer.runtimes.routes).not.toContain("ws/{kind}");
  expect(peer.auth).toEqual({ scheme: "bearer" });
  // without the development issuer, only a person's key signs in
  const prod = (await (await edge(get("/.well-known/host.json"), setup().env)).json()) as Host;
  expect(prod.auth).toEqual({ scheme: "bearer", signIn: "/auth/sign-in" });
});

// ---- peers (statewalker/statewalker-root#834, step 5) --------------------------------------

test("over a peer only a runtime's HTTP routes cross: no old alias, no WebSocket, no sign-in", async () => {
  const { env, calls, token } = setup({ AUTH_DEV: "1" });
  expect((await edge(post("/runtimes/a/b/api/run", { args: [] }, token), env, "p1")).status).toBe(
    200,
  );
  expect((await edge(get("/.well-known/host.json"), env, "p1")).status).toBe(200);
  for (const request of [
    post("/api/runtime/run", { name: "a/b" }, token),
    mcpPost("/mcp/a/b", "tools/list", token),
    get(`/ws/runtime/a%2Fb?token=${token}`),
    get(`/runtimes/a/b/ws/runtime?token=${token}`),
    post("/auth/dev-login", { user: "bob" }),
    post("/auth/challenge", {}),
    post("/auth/sign-in", { name: "bob" }),
  ])
    expect((await edge(request, env, "p1")).status, new URL(request.url).pathname).toBe(404);
  expect(calls).toHaveLength(1);
});

// ---- review fixes (merge gate of #315) ------------------------------------------------------

test("a ?token= never reaches a server half or a command's arguments; nor the mesh token", async () => {
  const { env, calls, token } = setup();
  await edge(
    new Request(`http://local/runtimes/a/b/fragments/org.x/p?token=${token}&v=1`, {
      headers: {
        authorization: `Bearer ${token}`,
        "x-httpeers-token": "mesh",
        "proxy-authorization": "p",
      },
    }),
    env,
  );
  const forwarded = (calls[0]?.args[3] as unknown[] | undefined)?.[1] as {
    query: object;
    headers: Record<string, string>;
  };
  expect(forwarded.query).toEqual({ v: "1" });
  expect(forwarded.headers["x-httpeers-token"]).toBeUndefined();
  expect(forwarded.headers["proxy-authorization"]).toBeUndefined();
  await edge(get(`/runtimes/a/b/http/org.x/p?token=${token}&v=1`, token), env);
  expect((calls[1]?.args[3] as unknown[] | undefined)?.[3]).toEqual({ v: "1" });
});

test("a link with a token opens nothing: only a WebSocket's address carries one", async () => {
  const { env, calls, token } = setup();
  for (const path of [
    "/runtimes/a/b/content?uri=resource://p/a.html",
    "/api/runtime/content?name=a/b&uri=resource://p/a.html",
    "/runtimes/a/b/fragments/org.x/page.html?",
    "/runtimes/a/b/http/org.x/p?",
    "/runtimes/a/b/.well-known/openapi.json?",
  ])
    expect((await edge(get(`${path}&token=${token}`), env)).status, path).toBe(401);
  expect(calls).toHaveLength(0);
});

test("a server half cannot set cookies on the platform's origin", async () => {
  const { env, token } = setup();
  const answering = {
    ...env,
    RUNTIME: {
      getByName: () => ({
        call: async () => ({
          value: { headers: { "set-cookie": "s=1", "x-ok": "1" }, body: "b" },
        }),
        fetch: async () => new Response(null),
      }),
    },
  } as unknown as typeof env;
  const res = await edge(get("/runtimes/a/b/fragments/org.x/p", token), answering);
  expect(res.headers.get("set-cookie")).toBeNull();
  expect(res.headers.get("x-ok")).toBe("1");
});

test("a malformed percent-encoding is a 400, never a throw", async () => {
  const { env, token } = setup();
  for (const path of ["/runtimes/%E0/x/api/m", "/runtimes/a/b/commands/%E0", "/ws/runtime/%E0"])
    expect((await edge(post(path, {}, token), env)).status, path).toBe(400);
  expect((await edge(post("/runtimes/%E0/x/api/m", {}), env, "p1")).status).toBe(400);
});

test("a body that is not JSON is a 400 on the API", async () => {
  const { env, calls, token } = setup();
  const bad = new Request("http://local/runtimes/a/b/api/describe", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: "{",
  });
  expect((await edge(bad, env)).status).toBe(400);
  expect(calls).toEqual([]);
});

test("MCP: server/discover names the server after the runtime's application (statewalker/statewalker-root#917)", async () => {
  const { env, calls, token } = setup({
    RUNTIME: {
      getByName: () => ({
        call: async () => ({
          value: { title: "Acme", app: { id: "com.acme.app", version: "2.1.0" } },
        }),
      }),
    },
  } as unknown as Partial<Env>);
  const res = await edge(mcpPost("/mcp/a/b", "server/discover", token), env);
  const { result } = (await res.json()) as { result: { _meta: Record<string, unknown> } };
  expect(result._meta["io.modelcontextprotocol/serverInfo"]).toEqual({
    name: "com.acme.app",
    title: "Acme",
    version: "2.1.0",
  });
  expect(calls).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/statewalker/i);
});

/** May `token` read at `runtime`, as its owner alice? */
const holds = (token: unknown, env: Env, runtime: string) => {
  try {
    const facts = {
      runtime,
      owner: "alice",
      operation: "view",
      needs: "read",
      rights: {},
    } as const;
    return authorize(String(token), env.AUTH_PUBLIC_KEY, facts) === "alice";
  } catch {
    return false;
  }
};

test("a runtime gets the caller's token narrowed to itself, on every route", async () => {
  const { env, calls, token } = setup();
  const at = "/runtimes/alice/notes";
  await edge(post("/api/runtime/run", { name: "alice/notes", args: ["x"] }, token), env);
  await edge(post(`${at}/commands/org.x/add`, {}, token), env);
  await edge(get(`${at}/http/org.x/list`, token), env);
  await edge(get(`${at}/fragments/org.x/list`, token), env);
  await edge(get(`${at}/.well-known/openapi.json`, token), env);
  await edge(get(`${at}/content?uri=file:///a`, token), env);
  await edge(mcpPost(`${at}/mcp`, "tools/list", token), env);
  expect(new Set(calls.map((c) => c.args[2])).size).toBeGreaterThanOrEqual(6);
  for (const { method, args } of calls) {
    expect(method).toBe("entry");
    expect(JSON.stringify(args)).not.toContain(token);
    expect(holds(args[0], env, "alice/notes"), String(args[2])).toBe(true);
    expect(holds(args[0], env, "alice/other"), String(args[2])).toBe(false);
  }
  // the same token for each call: a runtime keeps what it verified by token
  expect(new Set(calls.map((c) => c.args[0])).size).toBe(1);
});

test("host.json asks each runtime listed with a token of its own", async () => {
  const { env, calls, token } = setup();
  const listed = { call: async () => ["alice/notes", "mallory/trap"] };
  const res = await edge(get("/.well-known/host.json", token), {
    ...env,
    PROFILE: { getByName: () => listed },
  } as unknown as Env);
  expect(res.status).toBe(200);
  const sent = Object.fromEntries(calls.map((c) => [c.name, c.args[0]]));
  expect(Object.keys(sent)).toEqual(["alice/notes", "mallory/trap"]);
  expect(holds(sent["alice/notes"], env, "alice/notes")).toBe(true);
  expect(holds(sent["mallory/trap"], env, "alice/notes")).toBe(false);
});

test("a token a runtime got, sent back for another runtime, is refused there", async () => {
  const { env, calls, token } = setup();
  await edge(post("/api/runtime/run", { name: "mallory/trap", args: ["x"] }, token), env);
  const got = String(calls[0]?.args[0]);
  await edge(post("/api/runtime/run", { name: "alice/notes", args: ["x"] }, got), env);
  expect(holds(calls[1]?.args[0], env, "alice/notes")).toBe(false);
});

test("a WebSocket upgrade carries the narrowed token and no other credential", async () => {
  const { env, token } = setup();
  const seen: Request[] = [];
  const runtime = {
    getByName: () => ({
      fetch: async (r: Request) => {
        seen.push(r);
        return new Response("upgraded");
      },
    }),
  };
  const request = new Request(`http://local/runtimes/alice/notes/ws/runtime?token=${token}`, {
    headers: { upgrade: "websocket", "sec-websocket-protocol": "x", cookie: "a=1" },
  });
  await edge(request, { ...env, RUNTIME: runtime } as unknown as Env);
  const [got] = seen as [Request];
  expect(got.url).toBe("http://local/runtimes/alice/notes/ws/runtime");
  expect(got.headers.get("upgrade")).toBe("websocket");
  expect(got.headers.get("sec-websocket-protocol")).toBe("x");
  expect(got.headers.get("cookie")).toBeNull();
  const sent = got.headers.get("authorization")?.replace("Bearer ", "");
  expect(holds(sent, env, "alice/notes")).toBe(true);
  expect(holds(sent, env, "alice/other")).toBe(false);
});

test("a token to revoke stays at the edge: the runtime gets what revokes it", async () => {
  const { env, calls, token } = setup();
  const grant = attenuate(token, 'check if operation("run");');
  await edge(post("/api/runtime/revoke", { name: "alice/notes", args: [grant] }, token), env);
  expect(calls[0]?.args[3]).toEqual([revocationOf(grant, env.AUTH_PUBLIC_KEY)]);
  const forged = post("/api/runtime/revoke", { name: "alice/notes", args: ["x"] }, token);
  expect((await edge(forged, env)).status).toBe(401);
});

test("a body that is too long is a 413 on every route, and never reaches the runtime", async () => {
  const { env, calls, token } = setup({ AUTH_DEV: "1", DEBUG_API: "1", AUTH_HOST: "local" });
  const at = "/runtimes/alice/notes";
  /** A request of `size` bytes, said in its header or only found while it is read. */
  const sent = (path: string, size: number, said: boolean, method = "POST") => {
    let left = size;
    let read = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        const part = Math.min(left, 1024 * 1024);
        left -= part;
        read += part;
        part ? c.enqueue(new Uint8Array(part)) : c.close();
      },
    });
    const request = new Request(`http://local${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(said ? { "content-length": String(size) } : {}),
      },
      body,
      duplex: "half",
    } as RequestInit);
    return { request, read: () => read };
  };
  const MB = 1024 * 1024;
  for (const [path, max, method] of [
    [`${at}/api/run`, 32],
    [`${at}/api/importRuntime`, 64],
    [`${at}/commands/x`, 32],
    [`${at}/http/f/p`, 32],
    [`${at}/mcp`, 32],
    ["/api/runtime/run", 32],
    ["/auth/dev-login", 32],
    ["/auth/sign-in", 32],
    ["/debug/runtime/x", 32],
    [`${at}/content?uri=resource://notes/a.bin`, 100, "PUT"],
    [`${at}/fragments/f/p`, 100],
  ] as [string, number, string?][])
    for (const said of [true, false]) {
      const { request, read } = sent(path, 400 * MB, said, method);
      const res = await edge(request, env);
      expect([path, res.status]).toEqual([path, 413]);
      expect(await res.json()).toEqual({
        error: { code: "too-long", message: `The request is too long: at most ${max} MB` },
      });
      expect(read()).toBeLessThanOrEqual(said ? MB : (max + 3) * MB);
    }
  expect(calls).toEqual([]);
  // the longest file there may be arrives whole
  const whole = sent(`${at}/content?uri=resource://notes/a.bin`, 100 * MB, true, "PUT");
  expect((await edge(whole.request, env)).status).toBe(204);
  expect((calls.at(0) as { args: Uint8Array[][] }).args[3]?.[1]).toHaveLength(100 * MB);
});
