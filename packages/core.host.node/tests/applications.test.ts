// SPIKE (statewalker/statewalker-root#1062): external applications started from their fragments'
// declaration, on a small Worker written here: its origin, its values and secrets, what the front
// server changes in its answers, its life across a stop, a crash and a host's restart.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineFragment, type ExternalApplication, newCatalog } from "@statewalker/core.sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import {
  answerHeaders,
  applicationLabel,
  lacking,
  type NodeApplications,
  nodeApplications,
  withAncestors,
} from "../src/applications.js";

const WORKBENCH = "http://workbench.localhost:8080";
const ID = "org.example.counter";

const WORKER = `
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/crash") { setTimeout(() => process.exit(3), 10); return new Response("bye"); }
    if (url.pathname === "/env") return Response.json({
      ...env, KV: undefined, url: request.url, cookie: request.headers.get("cookie"),
      authorization: request.headers.get("authorization"), leaked: process.env.PLATFORM_KEY ?? null });
    if (url.pathname === "/echo") return new Response(request.body);
    if (url.pathname === "/ws") {
      const [client, server] = Object.values(new WebSocketPair());
      server.accept();
      server.addEventListener("message", (e) => e.data === "bye" ? server.close(4001, "asked") : server.send("got " + e.data));
      return new Response(null, { status: 101, webSocket: client });
    }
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

// CamelRun's needs (statewalker/statewalker-root#1065)
const service: ExternalApplication = {
  ...application,
  workers: {
    app: {
      config: "source/wrangler.jsonc",
      main: "worker.js",
      values: {
        ADMIN: { generated: "admin" },
        SIGNING: { generated: "signing", as: "ed25519-jwk" },
      },
    },
  },
  credentials: {
    admin: { header: "x-admin-key", value: { generated: "admin" } },
    tenant: { header: "authorization", prefix: "Bearer ", value: { kept: "tenantKey" } },
  },
};
const sources = () => {
  mkdirSync(join(dir, "app/source"));
  const config = readFileSync(join(dir, "app/wrangler.json"), "utf8").replace("worker.js", "x.ts");
  writeFileSync(join(dir, "app/source/wrangler.jsonc"), `// for wrangler dev\n${config}`);
};

test("its built entry and its configuration may be apart; a signing key is made once", async () => {
  sources();
  const h = await host(service);
  const { origin, state } = await control(h).start();
  expect(state).toBe("running");
  const signing = JSON.parse((await get(origin, "/env")).text).SIGNING;
  const key = JSON.parse(signing);
  expect(key).toMatchObject({
    kty: "OKP",
    crv: "Ed25519",
    d: expect.any(String),
    kid: expect.stringMatching(/^[\w-]{43}$/),
  });
  await crypto.subtle.importKey("jwk", key, { name: "Ed25519" }, false, ["sign"]);
  await h.close();
  const again = control(await host(service));
  const kept = await get((await again.status()).origin, "/env");
  expect(JSON.parse(kept.text).SIGNING).toBe(signing);
});

test("its manager calls its API with credentials it never holds", async () => {
  sources();
  const h = await host(service);
  const c = control(h);
  await expect(c.fetch("admin", "/env")).rejects.toThrow("not running");
  const { origin } = await c.start();
  const as = async (name: string) => (await c.fetch(name, "/env")).json();
  expect(await as("admin")).toMatchObject({ url: `${origin}/env`, authorization: null });
  await expect(c.fetch("tenant", "/env")).rejects.toThrow('No credential "tenant" yet');
  expect(await c.has("tenantKey")).toBe(false);
  await c.keep("tenantKey", "issued");
  expect(await c.has("tenantKey")).toBe(true);
  expect(await as("tenant")).toMatchObject({ authorization: "Bearer issued" });
  expect(await (await c.fetch("admin", "/echo", { method: "POST", body: "a body" })).text()).toBe(
    "a body",
  );
  await expect(c.keep("other", "x")).rejects.toThrow('no kept credential "other"');
  await expect(c.fetch("other", "/")).rejects.toThrow('no credential "other"');
  await expect(c.fetch("admin", "http://elsewhere/")).rejects.toThrow("Not a path");
});

test("a WebSocket passes both ways and closes with its code", async () => {
  const h = await host();
  const c = control(h);
  const { origin } = await c.start();
  const open = (path: string) =>
    new WebSocket(`ws://127.0.0.1:${h.port}${path}`, { headers: { host: new URL(origin).host } });
  const socket = open("/ws");
  const answers: string[] = [];
  socket.on("open", () => socket.send("one"));
  socket.on("message", (data) => {
    answers.push(String(data));
    socket.send("bye");
  });
  const closed = await new Promise((ok, fail) => {
    socket.on("close", (code, reason) => ok([code, String(reason)]));
    socket.on("error", fail);
  });
  expect(answers).toEqual(["got one"]);
  expect(closed).toEqual([4001, "asked"]);
  const refused = await new Promise((ok) => open("/count").on("error", (e) => ok(e.message)));
  expect(refused).toContain("200");
  // one left open does not hold the host
  await new Promise((ok) =>
    open("/ws")
      .on("error", () => {})
      .on("open", ok),
  );
  await h.close();
});

test("what the host lacks is told apart from what the application can do without", () => {
  const config = { durable_objects: { bindings: [{ name: "BOX", class_name: "BoxObject" }] } };
  const unsupported = ["containers[BoxObject] (no engine)", "images[IMAGES]"];
  expect(lacking(unsupported, { BOX: "a shell" }, config)).toEqual(["images[IMAGES]"]);
  expect(lacking(unsupported, undefined, config)).toEqual(unsupported);
});
