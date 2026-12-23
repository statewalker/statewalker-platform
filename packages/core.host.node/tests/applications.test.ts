// SPIKE (statewalker/statewalker-root#1062): external applications started from their fragments'
// declaration, on a small Worker written here: its origin, its values and secrets, what the front
// server changes in its answers, its life across a stop, a crash and a host's restart.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildProject } from "@statewalker/cellb/node";
import { defineFragment, type ExternalApplication, newCatalog } from "@statewalker/core.sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import {
  answerHeaders,
  applicationLabel,
  type NodeApplications,
  nodeApplications,
  withAncestors,
} from "../src/applications.js";

const WORKBENCH = "http://workbench.localhost:8080";
const ID = "org.example.counter";

const WORKER = `
import { DurableObject } from "cloudflare:workers";
export class Room extends DurableObject {
  async fetch(request) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.send("host " + request.headers.get("host") + " auth " + request.headers.get("authorization"));
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "second" } });
  }
  webSocketMessage(ws, message) {
    if (message === "bye") ws.close(4001, "as asked");
    else for (const one of this.ctx.getWebSockets()) one.send(message);
  }
  async webSocketClose(ws, code, reason) { await this.ctx.storage.put("closed", code + " " + reason); }
  closed() { return this.ctx.storage.get("closed"); }
}
let aborted = 0;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/crash") { setTimeout(() => process.exit(3), 10); return new Response("bye"); }
    if (url.pathname === "/env") return Response.json({
      ...env, KV: undefined, ROOM: undefined, url: request.url, cookie: request.headers.get("cookie"),
      authorization: request.headers.get("authorization"), leaked: process.env.PLATFORM_KEY ?? null });
    const room = env.ROOM.get(env.ROOM.idFromName("one"));
    if (url.pathname === "/room")
      return request.headers.get("upgrade") === "websocket" && !url.searchParams.has("refuse")
        ? room.fetch(request) : new Response("not here", { status: 403 });
    if (url.pathname === "/closed") return new Response(String(await room.closed()));
    if (url.pathname === "/poll") {
      await new Promise((ok) => request.signal.addEventListener("abort", ok));
      aborted++;
      return new Response("late");
    }
    if (url.pathname === "/aborted") return new Response(String(aborted));
    if (url.pathname === "/echo") return new Response(request.body);
    if (url.pathname === "/count") {
      const n = Number(await env.KV.get("n") ?? 0) + 1;
      await env.KV.put("n", String(n));
      return new Response(String(n));
    }
    const headers = new Headers({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'", "x-frame-options": "DENY" });
    headers.append("set-cookie", "a=1; Path=/; Domain=workbench.localhost; HttpOnly");
    headers.append("set-cookie", "b=2; Path=/");
    return new Response("ok", { headers });
  },
};`;

const application: ExternalApplication = {
  source: { repository: "https://example.org/counter", revision: "1", license: "MIT" },
  workers: {
    app: {
      config: "wrangler.json",
      values: {
        URL: { origin: "url" },
        KEY: { generated: "key", prefix: "key_v1_" },
        SAME: { generated: "key" },
        PLAIN: { generated: "plain", bytes: 34, encoding: "base64" },
        OAUTH: { secret: "oauth", optional: "sign-in" },
      },
    },
  },
  ingress: "app",
  origin: {},
  frames: { admin: { path: "/admin", sandbox: "allow-scripts", ancestors: "blocked" } },
  health: "/health",
};
const catalogOf = (app: ExternalApplication) =>
  newCatalog([], [defineFragment({ id: ID, application: app })]);

let dir: string;
let hosts: NodeApplications[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "applications-test-"));
  hosts = [];
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, "app/worker.js"), WORKER);
  writeFileSync(
    join(dir, "app/wrangler.json"),
    JSON.stringify({
      name: "counter",
      main: "worker.js",
      compatibility_date: "2026-02-24",
      compatibility_flags: ["nodejs_compat"],
      durable_objects: { bindings: [{ name: "ROOM", class_name: "Room" }] },
      migrations: [{ tag: "v1", new_sqlite_classes: ["Room"] }],
      kv_namespaces: [{ binding: "KV", id: "kv" }],
      vars: { KEPT: "yes" },
    }),
  );
});
afterEach(async () => {
  for (const h of hosts) await h.close();
  rmSync(dir, { recursive: true, force: true });
});

async function host(app = application) {
  const h = await nodeApplications({
    catalog: catalogOf(app),
    data: join(dir, "data"),
    folders: { [ID]: join(dir, "app") },
    workbench: WORKBENCH,
  });
  hosts.push(h);
  return h;
}
const control = (h: NodeApplications, runtime = "alice/one") => {
  const c = h.of(runtime, ID);
  if (!c) throw new Error("no application");
  return c;
};

/** A request to `origin` through the front server, as a browser sends it (`*.localhost`). */
const get = (origin: string, path: string, headers: Record<string, string> = {}, body?: string) =>
  new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((ok, fail) => {
    const { host, port } = new URL(origin);
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: body ? "POST" : "GET",
        headers: { host, ...headers },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (c) => {
          text += c;
        });
        res.on("end", () => ok({ status: res.statusCode ?? 0, headers: res.headers, text }));
      },
    );
    req.on("error", fail).end(body);
  });

test("starts from its declaration on an origin of its own, its values given, its requests whole", async () => {
  process.env.PLATFORM_KEY = "the host's";
  const h = await host();
  const c = control(h);
  const before = await c.status();
  expect(before.state).toBe("stopped"); // its origin is known before it starts
  expect((await get(before.origin, "/")).status).toBe(503);
  const s = await c.start();
  expect(s).toMatchObject({ state: "running", origin: before.origin });
  expect(s.origin).toBe(
    `http://${applicationLabel("alice/one", ID)}.workbench.localhost:${h.port}`,
  );

  const env = JSON.parse(
    (await get(s.origin, "/env", { cookie: "s=1", authorization: "Bearer its-own" })).text,
  );
  expect(env).toMatchObject({
    KEPT: "yes",
    URL: s.origin,
    url: `${s.origin}/env`,
    cookie: "s=1",
    authorization: "Bearer its-own",
    leaked: null,
  });
  expect(env.KEY).toMatch(/^key_v1_[\w-]{43}$/);
  expect(env.SAME).toBe(env.KEY);
  expect(env.PLAIN).toMatch(/^[A-Za-z0-9+/]{46}==$/); // what `atob` takes
  expect(env.OAUTH).toBeUndefined();
  expect((await get(s.origin, "/echo", {}, "a body")).text).toBe("a body");
  expect(
    (await get("http://other.workbench.localhost:1".replace(":1", `:${h.port}`), "/")).status,
  ).toBe(404);
  delete process.env.PLATFORM_KEY;
});

test("only the framed pages may be framed, by the workbench alone; no cookie reaches the workbench", async () => {
  const h = await host();
  const { origin } = await control(h).start();
  const admin = await get(origin, "/admin/posts");
  expect(admin.headers["content-security-policy"]).toBe(
    `default-src 'self'; frame-ancestors ${WORKBENCH}`,
  );
  expect(admin.headers["x-frame-options"]).toBeUndefined();
  expect(admin.headers["set-cookie"]).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/"]);
  const consent = await get(origin, "/administrator");
  expect(consent.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(consent.headers["x-frame-options"]).toBe("DENY");
  expect(withAncestors(undefined, WORKBENCH)).toBe(`frame-ancestors ${WORKBENCH}`);
  expect(answerHeaders({ "x-frame-options": "DENY" }, "/admin", application, WORKBENCH)).toEqual({
    "content-security-policy": `frame-ancestors ${WORKBENCH}`,
  });
});

test("a secret is given, never read back, kept for the host's user alone", async () => {
  const h = await host();
  const c = control(h);
  await c.start();
  const given = await c.secret("oauth", "s3cret");
  expect(given.secrets).toEqual([{ name: "oauth", given: true, optional: "sign-in" }]);
  expect(JSON.stringify([given, await c.log()])).not.toContain("s3cret");
  await expect(c.secret("other", "x")).rejects.toThrow('declares no secret "other"');
  await c.stop();
  const { origin } = await c.start();
  expect(JSON.parse((await get(origin, "/env")).text).OAUTH).toBe("s3cret");
  const file = join(dir, "data", applicationLabel("alice/one", ID), "secrets.json");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).toContain("s3cret"); // not encrypted: #1040's to decide
});

test("each app runtime has its own; data, secrets and the wish to run survive the host", async () => {
  const h = await host();
  const [one, two] = [await control(h).start(), await control(h, "bob/one").start()];
  expect(one.origin).not.toBe(two.origin);
  await get(one.origin, "/count");
  expect((await get(one.origin, "/count")).text).toBe("2");
  expect((await get(two.origin, "/count")).text).toBe("1");
  const key = JSON.parse((await get(one.origin, "/env")).text).KEY;
  await control(h, "bob/one").stop();
  await h.close();

  const again = await host();
  expect((await control(again).status()).state).toBe("running"); // with no one asking
  expect((await control(again, "bob/one").status()).state).toBe("stopped");
  const { origin } = await control(again).status();
  expect((await get(origin, "/count")).text).toBe("3");
  expect(JSON.parse((await get(origin, "/env")).text).KEY).toBe(key);
});

test("a crash, a missing secret and a missing build are said, not thrown at the platform", async () => {
  const h = await host();
  const c = control(h);
  const { origin } = await c.start();
  await get(origin, "/crash");
  await expect.poll(async () => (await c.status()).state).toBe("failed");
  expect((await c.status()).error).toContain("3");
  expect((await get(origin, "/")).status).toBe(503);
  expect((await c.start()).state).toBe("running");
  await h.close();

  const worker = application.workers.app;
  const needs = await host({
    ...application,
    workers: { app: { ...worker, config: "wrangler.json", values: { K: { secret: "k" } } } },
  });
  // it ran when the last host stopped, so this one tried to start it
  expect(await control(needs).status()).toMatchObject({
    state: "failed",
    error: 'It needs the secret "k", which its owner has not given',
  });
  const unbuilt = await host({ ...application, workers: { app: { config: "dist/none.json" } } });
  expect((await control(unbuilt).start()).error).toContain("build the application first");
});

/** A WebSocket to `origin` through the front server, its messages as they come. */
async function socket(origin: string, path: string, headers: Record<string, string> = {}) {
  const { host, port } = new URL(origin);
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, ["first", "second"], {
    headers: { host, ...headers },
  });
  const got: (string | Buffer)[] = [];
  ws.on("message", (data: Buffer, binary) => got.push(binary ? data : data.toString()));
  const closed = new Promise<string>((ok) => ws.on("close", (c, r) => ok(`${c} ${r}`)));
  await new Promise<void>((ok, fail) => {
    ws.on("open", ok).on("error", fail);
    ws.on("unexpected-response", (_, res) => fail(new Error(`refused ${res.statusCode}`)));
  });
  return { ws, got, closed };
}

test("a WebSocket of its Durable Object: text, binary, protocol, closes and refusals pass whole", async () => {
  const h = await host();
  const c = control(h);
  const { origin } = await c.status();
  await expect(socket(origin, "/room")).rejects.toThrow("refused 503");
  await c.start();
  const a = await socket(origin, "/room", { authorization: "Bearer its-own" });
  const b = await socket(origin, "/room");
  expect(a.ws.protocol).toBe("second");
  await expect.poll(() => a.got[0]).toBe(`host ${new URL(origin).host} auth Bearer its-own`);
  await expect.poll(() => b.got.length).toBe(1);
  const long = "é".repeat(100_000);
  a.ws.send(long);
  a.ws.send(Buffer.from([0, 255, 7]));
  await expect.poll(() => b.got.length).toBe(3);
  expect(b.got[1]).toBe(long);
  expect(b.got[2]).toEqual(Buffer.from([0, 255, 7]));

  a.ws.close(4002, "mine");
  await expect.poll(async () => (await get(origin, "/closed")).text).toBe("4002 mine");
  b.ws.send("bye");
  expect(await b.closed).toBe("4001 as asked");

  await expect(socket(origin, "/room?refuse")).rejects.toThrow("refused 403");
  await expect(socket(`http://other.workbench.localhost:${h.port}`, "/room")).rejects.toThrow(
    "refused 404",
  );
  const last = await socket(origin, "/room");
  await c.stop(); // an open socket does not hold it
  expect(await last.closed).toMatch(/^100[16] /);
});

test("a client that goes away aborts the Worker's request", async () => {
  const h = await host();
  const { origin } = await control(h).start();
  const { host: name, port } = new URL(origin);
  const poll = request({ host: "127.0.0.1", port, path: "/poll", headers: { host: name } });
  poll.on("error", () => {});
  poll.end();
  await new Promise((ok) => setTimeout(ok, 300));
  poll.destroy();
  await expect.poll(async () => (await get(origin, "/aborted")).text).toBe("1");
});

test("an application `cellb build` wrote starts as built, its values given, its objects kept", async () => {
  await buildProject(join(dir, "app"), join(dir, "app/dist/cellb"));
  rmSync(join(dir, "app/worker.js")); // only the build is there
  const worker = application.workers.app;
  const built = {
    ...application,
    workers: { app: { ...worker, config: "dist/cellb/wrangler.json" } },
  };
  const h = await host(built);
  const s = await control(h).start();
  expect(s).toMatchObject({ state: "running" });
  expect(JSON.parse((await get(s.origin, "/env")).text)).toMatchObject({
    KEPT: "yes",
    URL: s.origin,
  });
  const a = await socket(s.origin, "/room");
  a.ws.close(4002, "mine");
  await expect.poll(async () => (await get(s.origin, "/closed")).text).toBe("4002 mine");
  await h.close();
  const again = await host(built);
  expect((await get((await control(again).status()).origin, "/closed")).text).toBe("4002 mine");
});
