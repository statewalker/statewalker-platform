// An application's page served from Node (statewalker/statewalker-root#763, template; out of
// apps/platform-model's scripts/run.ts, which the platform review lists as generic code an app
// should not carry): the files of its `web/`, the JSON API and login answered by the host's
// `fetch`, nothing outside `web/`.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { type AddressInfo, connect as connectTcp, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { servePage } from "../src/serve-page.js";

const closing: { close(): void }[] = [];
afterEach(() => {
  for (const s of closing.splice(0)) s.close();
});

async function app(
  connect?: Parameters<typeof servePage>[0]["connect"],
  more: Partial<Parameters<typeof servePage>[0]> = {},
) {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web/build"), { recursive: true });
  writeFileSync(join(root, "web/index.html"), "<!doctype html><head><title>t</title></head>");
  writeFileSync(join(root, "web/build/app.js"), "export {}");
  mkdirSync(join(root, "web/build/chunks"));
  writeFileSync(join(root, "web/build/chunks/react-a1b2.js"), "export {}");
  writeFileSync(join(root, "secret.txt"), "not served");
  const seen: string[] = [];
  const server = await servePage({
    root,
    port: 0,
    fetch: async (req) => {
      seen.push(`${req.method} ${new URL(req.url).pathname} ${await req.text()}`);
      return Response.json({ ok: true });
    },
    ...(connect ? { connect } : {}),
    ...more,
  });
  closing.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, seen };
}

test("serves web/: the page at /, its build with its type", async () => {
  const { base } = await app();
  const page = await fetch(`${base}/`);
  expect(page.headers.get("content-type")).toBe("text/html");
  expect(await page.text()).toContain("<title>t</title>");
  const js = await fetch(`${base}/build/app.js`);
  expect(js.headers.get("content-type")).toBe("text/javascript");
  expect((await fetch(`${base}/build/none.js`)).status).toBe(404);
});

test("a browser keeps the build: a chunk for good, any other file as long as it is the same", async () => {
  const { base } = await app();
  const first = await fetch(`${base}/build/app.js`);
  expect(first.headers.get("cache-control")).toBe("no-cache");
  const etag = first.headers.get("etag") ?? "";
  const ask = (path: string, version: string) =>
    fetch(`${base}${path}`, { headers: { "if-none-match": version } });
  const again = await ask("/build/app.js", etag);
  expect([again.status, await again.text()]).toEqual([304, ""]);
  expect((await ask("/build/app.js", 'W/"other"')).status).toBe(200);
  expect((await ask("/", etag)).status).toBe(200);
  const chunk = await fetch(`${base}/build/chunks/react-a1b2.js`);
  expect(chunk.headers.get("cache-control")).toContain("immutable");
});

test("a public address is the host's alone: none of the page's files, paths or headers", async () => {
  const { base, seen } = await app(undefined, {
    sites: { origin: "http://{name}.sites.localhost" },
  });
  const port = Number(new URL(base).port);
  for (const path of ["/", "/build/app.js", "/none"]) {
    const res = await get(port, `tools.sites.localhost:${port}`, path);
    expect([res.status, res.body], path).toEqual([200, '{"ok":true}']);
    expect(Object.keys(res.headers).filter((h) => /policy|cross-origin/.test(h))).toEqual([]);
  }
  expect(seen).toEqual(["GET / ", "GET /build/app.js ", "GET /none "]);
  expect((await get(port, `localhost:${port}`, "/")).body).toContain("<title>t</title>");
});

test("the target of a request never chooses its host", async () => {
  const hosts: string[] = [];
  const { base } = await app(undefined, {
    sites: { origin: "http://{name}.sites.localhost" },
    fetch: async (req) => {
      hosts.push(new URL(req.url).hostname);
      return new Response("the host's");
    },
  });
  const at = (host: string, path: string) => get(Number(new URL(base).port), host, path);
  // a link to the page that names a site: what is there would run on the page's own origin
  for (const path of [
    "//tools.sites.localhost/api/x",
    "/\\tools.sites.localhost/api/x",
    "http://tools.sites.localhost/api/x",
  ])
    expect((await at("app.localhost", path)).body, path).not.toBe("the host's");
  expect(hosts).toEqual([]);
  // and a site's address that names the page's host
  for (const path of ["//app.localhost/.well-known/host.json", "/\\app.localhost/api/x"])
    await at("tools.sites.localhost", path);
  expect((await at("tools.sites.localhost", "http://app.localhost/api/x")).status).toBe(400);
  expect(hosts).toEqual(["tools.sites.localhost", "tools.sites.localhost"]);
  for (const path of ["//", "//:x/"]) expect((await at("app.localhost", path)).status).toBe(404);
});

test("the origins untrusted code runs on get files under a policy, and no API or login", async () => {
  const { base, seen } = await app();
  const at = (path: string, host: string) => get(Number(new URL(base).port), host, path);
  const apart = "sbx-0123456789abcdef.localhost:80";
  const policy = async (path: string) => (await at(path, apart)).headers["content-security-policy"];
  expect((await at("/build/app.js", apart)).status).toBe(200);
  for (const path of ["/build/app.js", "/none", "/api/x"])
    expect(await policy(path), path).toContain("connect-src 'none'; frame-src 'none'");
  for (const path of ["/api/x", "/auth/dev-login", "/runtimes/alice/x", "/.well-known/x"])
    expect((await at(path, apart)).status, path).toBe(404);
  expect((await at("/api/x", "SBX-0123456789abcdef.localhost.:80")).status).toBe(404);
  expect(seen).toEqual([]);
  expect((await at("/api/x", "localhost")).status).toBe(200);
});

test("on a domain of its own for sessions, their shell, and the page told where they are", async () => {
  const shell = mkdtempSync(join(tmpdir(), "serve-shell-"));
  writeFileSync(join(shell, "relay.html"), "the shell");
  writeFileSync(join(shell, "index.html"), "the fallback");
  const { base, seen } = await app(undefined, {
    hosts: [{ match: /^ps-[a-z0-9-]+\.localhost$/, root: shell }],
    sessionZone: "s.example.org",
    // public addresses that would take the zone's names too: they stay the sessions'
    sites: { origin: "https://{name}.s.example.org", own: "example.org" },
  });
  const at = (host: string, path: string) => get(Number(new URL(base).port), host, path);
  expect((await at("abc.s.example.org", "/relay.html")).body).toBe("the shell");
  // its API is not there, nor on a name below another
  expect((await at("abc.s.example.org", "/api/x")).body).toBe("the fallback");
  expect((await at("a.b.s.example.org", "/api/x")).status).toBe(404);
  expect(seen).toEqual([]);
  const meta = '<meta name="peershare-session-origin" content="https://{name}.s.example.org">';
  expect((await at("example.org", "/")).body).toContain(meta);
  expect((await at("example.org", "/index.html")).body).toContain(meta);
});

test("nothing outside web/, however the path is spelled", async () => {
  const { base } = await app();
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/build/..%2f..%2fsecret.txt"])
    expect((await fetch(`${base}${path}`)).status, path).toBe(404);
});

test("the JSON API and login go to the host's fetch, with their bodies", async () => {
  const { base, seen } = await app();
  const api = await fetch(`${base}/api/runtime/alice%2Fx/run`, { method: "POST", body: "[1]" });
  expect(await api.json()).toEqual({ ok: true });
  await fetch(`${base}/auth/login`, { method: "POST", body: "{}" });
  expect(seen).toEqual(["POST /api/runtime/alice%2Fx/run [1]", "POST /auth/login {}"]);
});

test("a runtime's prefix goes to the host's fetch too (root#834)", async () => {
  const { base, seen } = await app();
  await fetch(`${base}/runtimes/alice/x/api/run`, { method: "POST", body: "{}" });
  expect(seen).toEqual(["POST /runtimes/alice/x/api/run {}"]);
});

test("the host's discovery goes to the host's fetch (root#834)", async () => {
  const { base, seen } = await app();
  await fetch(`${base}/.well-known/host.json`);
  await fetch(`${base}/runtimes/alice/x/.well-known/openapi.json`);
  expect(seen).toEqual([
    "GET /.well-known/host.json ",
    "GET /runtimes/alice/x/.well-known/openapi.json ",
  ]);
});

test("the host's fetch sees every request header and sends every response header back", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  let seen: Headers | undefined;
  const server = await servePage({
    root,
    port: 0,
    fetch: async (req) => {
      seen = req.headers;
      return new Response("x", {
        status: 302,
        headers: { location: "/elsewhere", etag: '"1"', "content-type": "text/plain" },
      });
    },
  });
  closing.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const res = await fetch(`${base}/runtimes/a/b/fragments/f/p`, {
    redirect: "manual",
    headers: { accept: "text/html", "if-none-match": '"0"' },
  });
  expect(seen?.get("accept")).toBe("text/html");
  // who connects, where nobody in front says
  expect(seen?.get("x-forwarded-for")).toBe("127.0.0.1");
  expect(seen?.get("if-none-match")).toBe('"0"');
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/elsewhere");
  expect(res.headers.get("etag")).toBe('"1"');
});

test("a host's fetch that throws is a 500, and the server keeps serving", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  writeFileSync(join(root, "web/index.html"), "<!doctype html>");
  const server = await servePage({
    root,
    port: 0,
    fetch: async () => {
      throw new URIError("URI malformed");
    },
  });
  closing.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  expect((await fetch(`${base}/runtimes/%E0/x/api/m`, { method: "POST" })).status).toBe(500);
  expect((await fetch(`${base}/`)).status).toBe(200);
});

test("a connection at the runtime's prefix is bridged by connect", async () => {
  const asked: string[] = [];
  const { base } = await app(async (name, kind, token) => {
    asked.push(`${name} ${kind} ${token}`);
    throw Object.assign(new Error("refused"), { status: 403 });
  });
  await new Promise<void>((resolve) => {
    const req = request(`${base}/runtimes/alice/my%20x/ws/events?token=t`, {
      headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13" },
    });
    for (const e of ["upgrade", "response", "error", "close"]) req.on(e, () => resolve());
    req.end();
  });
  expect(asked).toEqual(["alice/my x events t"]);
});

test("a connection the runtime ends closes the page's socket", async () => {
  const { port1, port2 } = new MessageChannel();
  const { base } = await app(async () => ({ port: port2 as never, close: () => port2.close() }));
  const ws = new WebSocket(`${base.replace("http", "ws")}/runtimes/ann/home/ws/runtime?token=t`);
  await new Promise((resolve) => ws.addEventListener("open", resolve));
  const closed = new Promise((resolve) => ws.addEventListener("close", resolve));
  port1.close();
  await closed;
  expect(ws.readyState).toBe(WebSocket.CLOSED);
}, 5_000);

test("a connection to a malformed name is refused, and the server keeps serving (gate of #300)", async () => {
  const { base } = await app(async () => {
    throw new Error("not reached");
  });
  const status = await new Promise<string>((resolve) => {
    const req = request(`${base}/ws/runtime/%E0%A4%A`, {
      headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13" },
    });
    req.on("upgrade", () => resolve("upgraded"));
    req.on("response", (res) => resolve(String(res.statusCode)));
    req.on("error", (e) => resolve(`error ${e.message}`));
    req.on("close", () => resolve("closed"));
    req.end();
  });
  expect(status).not.toBe("upgraded");
  expect((await fetch(`${base}/`)).status).toBe(200);
});

test("a host the page names is served from its own folder, at its root (a session origin's shell)", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  writeFileSync(join(root, "web/index.html"), "<!doctype html><title>page</title>");
  const shell = join(root, "shell");
  mkdirSync(join(shell, "_shell"), { recursive: true });
  writeFileSync(join(shell, "index.html"), "<!doctype html><title>empty session</title>");
  writeFileSync(join(shell, "relay.html"), "<!doctype html><title>relay</title>");
  writeFileSync(join(shell, "relay-sw.js"), "self.x = 1");
  writeFileSync(join(shell, "_shell/relay.js"), "relay()");
  writeFileSync(join(root, "secret.txt"), "not served");
  const server = await servePage({
    root,
    port: 0,
    hosts: [{ match: /^ps-[a-z2-7]+\.localhost$/, root: shell }],
  });
  closing.push(server);
  const port = (server.address() as AddressInfo).port;
  const get = (host: string, path: string) =>
    new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"]), body }),
        );
      });
      req.on("error", reject);
      req.end();
    });
  const session = `ps-abc.localhost:${port}`;
  expect(await get(session, "/relay.html")).toMatchObject({
    status: 200,
    body: "<!doctype html><title>relay</title>",
  });
  expect(await get(session, "/relay-sw.js")).toMatchObject({
    status: 200,
    type: "text/javascript",
  });
  expect((await get(session, "/_shell/relay.js")).body).toBe("relay()");
  // every other path is the shell's fallback page: its worker answers it once installed
  expect(await get(session, "/some/app/page")).toMatchObject({
    status: 200,
    body: "<!doctype html><title>empty session</title>",
  });
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt"])
    expect((await get(session, path)).body, path).not.toBe("not served");
  // the page's own host, and any other, is the page
  expect((await get(`127.0.0.1:${port}`, "/?host=browser")).body).toContain("<title>page</title>");
  expect((await get(`ps-ABC!.localhost:${port}`, "/?host=browser")).body).toContain(
    "<title>page</title>",
  );
});

test("an application's hosting needs: COOP and COEP on the page, COEP and CORP on its frames", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  const shell = mkdtempSync(join(tmpdir(), "serve-shell-"));
  mkdirSync(join(root, "web"), { recursive: true });
  writeFileSync(join(root, "web/index.html"), "<!doctype html><title>t</title>");
  writeFileSync(join(shell, "index.html"), "<!doctype html><title>shell</title>");
  const serve = async (hosting?: { crossOriginIsolated?: boolean }) => {
    const server = await servePage({
      root,
      port: 0,
      fetch: async () => Response.json({ ok: true }),
      hosts: [{ match: /^ps-[a-z0-9-]+\.localhost$/, root: shell }],
      ...(hosting ? { hosting } : {}),
    });
    closing.push(server);
    return (server.address() as AddressInfo).port;
  };
  const isolated = await serve({ crossOriginIsolated: true });
  for (const path of ["/", "/api/runtime/run"]) {
    const res = await fetch(`http://127.0.0.1:${isolated}${path}`);
    expect(res.headers.get("cross-origin-opener-policy"), path).toBe("same-origin");
    expect(res.headers.get("cross-origin-embedder-policy"), path).toBe("require-corp");
  }
  // a session origin the page frames (ps-<name>.localhost): its own COEP, and CORP for the page
  const frame = await get(isolated, "ps-preview.localhost", "/");
  expect(frame.headers["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(frame.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  const plain = await serve();
  const res = await fetch(`http://127.0.0.1:${plain}/`);
  expect(res.headers.get("cross-origin-opener-policy")).toBeNull();
  expect(
    (await get(plain, "ps-preview.localhost", "/")).headers["cross-origin-embedder-policy"],
  ).toBeUndefined();
});

/** A GET with its own Host header (fetch does not let one set it). */
interface Got {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}
const get = (port: number, host: string, path: string) =>
  new Promise<Got>((resolve, reject) => {
    request({ port, host: "127.0.0.1", path, headers: { host } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    })
      .on("error", reject)
      .end();
  });

test("with no host fetch (the runtime in the tab), the page without ?host= goes to ?host=browser", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web"), { recursive: true });
  writeFileSync(join(root, "web/index.html"), "<!doctype html><title>t</title>");
  const server = await servePage({ root, port: 0 });
  closing.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const bare = await fetch(`${base}/?runtime=alice/x`, { redirect: "manual" });
  expect(bare.status).toBe(302);
  expect(bare.headers.get("location")).toBe("/?runtime=alice%2Fx&host=browser");
  // a host named, and the page's other files, are served as they are
  expect((await fetch(`${base}/?host=browser`, { redirect: "manual" })).status).toBe(200);
  expect((await fetch(`${base}/index.html?host=server`, { redirect: "manual" })).status).toBe(200);
});

test("with a host fetch, the page without ?host= is served as it is (the runtime on the server)", async () => {
  const { base } = await app();
  expect((await fetch(`${base}/`, { redirect: "manual" })).status).toBe(200);
});

/** Sends raw bytes on a connection of its own; `reset` ends it at once, else the answer. */
const raw = (base: string, text: string, reset = false) =>
  new Promise<string>((done) => {
    const socket = connectTcp(Number(new URL(base).port), "127.0.0.1", () => {
      socket.write(text);
      if (reset) setTimeout(() => socket.resetAndDestroy(), 30);
    });
    let got = "";
    socket.on("data", (d) => {
      got += d;
      socket.destroy();
    });
    socket.on("error", () => {});
    socket.on("close", () => done(got));
  });

test("no request ends the server: a broken address, a client that leaves half way (gate of #715)", async () => {
  // an unhandled rejection in a listener ends the process outside of a test runner
  const unhandled: unknown[] = [];
  const hear = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", hear);
  process.on("uncaughtException", hear);
  let closed = 0;
  const { base, seen } = await app(async () => {
    await new Promise((r) => setTimeout(r, 100));
    return { port: new MessageChannel().port1 as never, close: () => closed++ };
  });
  const upgrade =
    "Host: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: a\r\n\r\n";
  expect(await raw(base, "GET / HTTP/1.1\r\nHost: x:y\r\n\r\n")).toContain("400");
  const broken = upgrade.replace("Host: x", "Host: x:y");
  expect(await raw(base, `GET / HTTP/1.1\r\n${broken}`)).toContain("400");
  expect(await raw(base, `GET // HTTP/1.1\r\n${upgrade}`)).toContain("404");
  await raw(base, "POST /auth/x HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nabc", true);
  await raw(base, `GET /runtimes/alice/x/ws/runtime?token=t HTTP/1.1\r\n${upgrade}`, true);
  await new Promise((r) => setTimeout(r, 200));
  process.off("unhandledRejection", hear);
  process.off("uncaughtException", hear);
  expect(unhandled).toEqual([]);
  expect(closed).toBe(1); // the runtime's end does not stay open for a page that left
  expect(seen).toEqual([]);
  expect((await fetch(`${base}/`)).status).toBe(200);
});

test("a large body is held for a known caller only", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  let held = 0;
  const server = await servePage({
    root,
    port: 0,
    known: (authorization) => authorization === "Bearer good",
    fetch: async (req) => {
      held = (await req.arrayBuffer()).byteLength;
      return Response.json({});
    },
  });
  closing.push(server);
  const send = async (size: number, authorization?: string, path = "/api/x") => {
    held = 0;
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method: "POST",
      body: new Uint8Array(size),
      ...(authorization ? { headers: { authorization } } : {}),
    }).catch(() => undefined); // refused while it was still sending
    return [res?.status ?? 413, held];
  };
  const large = 3 * 1024 * 1024;
  expect(await send(1000)).toEqual([200, 1000]);
  expect(await send(large)).toEqual([413, 0]);
  expect(await send(large, "Bearer bad")).toEqual([413, 0]);
  expect(await send(large, "Bearer good")).toEqual([200, large]);
  // nobody's is held when it is longer than the host takes; an application that is moved may be
  const longer = 101 * 1024 * 1024;
  expect(await send(longer, "Bearer good")).toEqual([413, 0]);
  expect(await send(longer, "Bearer good", "/moves/alice/x")).toEqual([200, longer]);
});

test("clients that ask for a large file and do not read hold none of it (gate of #715)", async () => {
  const root = mkdtempSync(join(tmpdir(), "serve-page-"));
  mkdirSync(join(root, "web"));
  const size = 20 * 1024 * 1024;
  writeFileSync(join(root, "web/large.js"), Buffer.alloc(size, 1));
  const server = await servePage({ root, port: 0 });
  closing.push(server);
  const { port } = server.address() as AddressInfo;
  const before = process.memoryUsage().arrayBuffers;
  const waiting = await Promise.all(
    Array.from(
      { length: 20 },
      () =>
        new Promise<Socket>((asked) => {
          const socket = connectTcp(port, "127.0.0.1", () => {
            socket.pause();
            socket.write("GET /large.js HTTP/1.1\r\nHost: x\r\n\r\n");
            setTimeout(() => asked(socket), 300);
          });
          socket.on("error", () => {});
        }),
    ),
  );
  expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(3 * size);
  for (const socket of waiting) socket.destroy();
  const whole = await fetch(`http://127.0.0.1:${port}/large.js`);
  expect(whole.headers.get("content-length")).toBe(String(size));
  expect((await whole.arrayBuffer()).byteLength).toBe(size);
});
