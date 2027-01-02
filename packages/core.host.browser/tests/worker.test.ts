// The browser host, checked where there is no browser: CellB and SQLite are stand-ins, the worker's
// scope a fake. serveBrowserHost runs the application's Worker under the pool its name gives,
// answers the page's requests, relays a connection, and reports a failure instead of throwing.

import { verifyToken } from "@statewalker/core.sdk/access/tokens";
import { beforeEach, expect, test, vi } from "vitest";

const started: Record<string, unknown>[] = [];
const owners = vi.hoisted(() => ({ all: [] as string[] }));
const runtime = {
  env: { PROFILE: { getByName: () => ({ call: async () => owners.all }) } },
  fetch: vi.fn(async (request: Request) => {
    if (request.url.includes("/ws/"))
      return Object.assign(new Response(null), { webSocket: undefined });
    return new Response(JSON.stringify({ path: new URL(request.url).pathname }), {
      headers: { "content-type": "application/json" },
    });
  }),
};
vi.mock("@sqlite.org/sqlite-wasm", () => ({ default: async () => ({}) }));
vi.mock("@statewalker/cellb/browser", () => ({
  PRIVATE_NETWORK: { allow: ["public", "private"] },
  browserProjectRuntime: async (options: Record<string, unknown>) => {
    started.push(options);
    return { runtime };
  },
}));

const { holdPool, isPlatformCode, serveBrowserHost, storageOf } = await import("../src/worker.js");

function fakeScope() {
  const posted: unknown[] = [];
  const scope = {
    onmessage: null as
      | ((e: { data: Record<string, unknown>; ports: readonly MessagePort[] }) => unknown)
      | null,
    postMessage: (message: unknown) => posted.push(message),
  };
  return { scope, posted };
}

beforeEach(() => {
  started.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) =>
      String(url).endsWith("wrangler.json")
        ? Response.json({ name: "app", vars: {} })
        : new Response("export default {}"),
    ),
  );
});

test("a name gives the application its own pool and files", () => {
  expect(storageOf("template")).toEqual({ pool: "template", filesDir: "template-files" });
  expect(() => storageOf("Two Words")).toThrow(/\[a-z0-9-\]/);
});

test("runs the Worker under the name's pool, with keys of its own and no development sign-in", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "template", base: "http://app/build/cellb-host.js", scope });
  expect(posted).toEqual([{ ready: true }]);
  expect(started).toHaveLength(1);
  const options = started[0] as {
    pool: string;
    filesDir: string;
    code: { bundle: string };
    config: { vars: Record<string, string> };
  };
  expect([options.pool, options.filesDir]).toEqual(["template", "template-files"]);
  expect(options.code.bundle).toBe("export default {}");
  expect(options.config.vars.AUTH_DEV).toBe("0");
  expect(options.config.vars.AUTH_PUBLIC_KEY).toMatch(/^[0-9a-f]+$/);
  expect(options.config.vars.DEBUG_API).toBeUndefined();
});

test("?debug=1 on its URL turns the debug routes on", async () => {
  const { scope } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js?debug=1", scope });
  expect((started[0] as { config: { vars: Record<string, string> } }).config.vars.DEBUG_API).toBe(
    "1",
  );
});

test("signs its own page in without a login; the application's Worker never hears of it", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js", scope });
  runtime.fetch.mockClear();
  const ask = async (user: unknown) => {
    const body = JSON.stringify({ user });
    await scope.onmessage?.({
      data: { id: 1, path: "/auth/local", method: "POST", body },
      ports: [],
    });
    const { status, body: bytes } = posted.at(-1) as { status: number; body: ArrayBuffer };
    return { status, reply: JSON.parse(new TextDecoder().decode(bytes)) };
  };
  const { vars } = (started[0] as { config: { vars: Record<string, string> } }).config;
  const { status, reply } = await ask("alice");
  expect(status).toBe(200);
  expect(verifyToken(reply.token, vars.AUTH_PUBLIC_KEY as string).user).toBe("alice");
  expect((await ask("Not a name")).status).toBe(400);
  expect(runtime.fetch).not.toHaveBeenCalled();
});

test("answers a request with its status, type and bytes", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js", scope });
  await scope.onmessage?.({ data: { id: 7, path: "/api/runtime/run", method: "POST" }, ports: [] });
  const reply = posted[1] as { id: number; status: number; type: string; body: ArrayBuffer };
  expect([reply.id, reply.status, reply.type]).toEqual([7, 200, "application/json"]);
  expect(JSON.parse(new TextDecoder().decode(reply.body))).toEqual({ path: "/api/runtime/run" });
});

test("answers with the response's headers; a request that throws is a 500, never left unanswered", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js", scope });
  await scope.onmessage?.({ data: { id: 8, path: "/api/runtime/run", method: "POST" }, ports: [] });
  const reply = posted.at(-1) as { headers: Record<string, string> };
  expect(reply.headers["content-type"]).toBe("application/json");
  runtime.fetch.mockImplementationOnce(async () => {
    throw new URIError("URI malformed");
  });
  await scope.onmessage?.({ data: { id: 9, path: "/runtimes/%E0/x", method: "GET" }, ports: [] });
  const failed = posted.at(-1) as { id: number; status: number; body: ArrayBuffer };
  expect([failed.id, failed.status]).toEqual([9, 500]);
  expect(JSON.parse(new TextDecoder().decode(failed.body))).toEqual({
    error: { code: "internal", message: "URI malformed" },
  });
});

test("a refused connection closes the page's port", async () => {
  const { scope } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js", scope });
  const { port1, port2 } = new MessageChannel();
  const closed = vi.spyOn(port2, "close");
  await scope.onmessage?.({
    data: { connect: "alice/notes", kind: "storage", token: "t" },
    ports: [port2],
  });
  const request = runtime.fetch.mock.calls.at(-1)?.[0] as Request;
  expect(new URL(request.url).pathname).toBe("/runtimes/alice/notes/ws/storage");
  expect(request.headers.get("Upgrade")).toBe("websocket");
  expect(closed).toHaveBeenCalled();
  port1.close();
});

test("a connection that ends is told to the page, which connects again", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/cellb-host.js", scope });
  const socket = Object.assign(new EventTarget(), { accept() {}, send() {} });
  runtime.fetch.mockResolvedValueOnce(
    Object.assign(new Response(null), { webSocket: socket as never }),
  );
  const { port1, port2 } = new MessageChannel();
  await scope.onmessage?.({
    data: { id: 4, connect: "alice/notes", kind: "runtime", token: "t" },
    ports: [port2],
  });
  expect(posted).toEqual([{ ready: true }]);
  socket.dispatchEvent(new Event("close"));
  expect(posted.at(-1)).toEqual({ closed: 4 });
  port1.close();
});

test("a failure is posted, not thrown", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({ name: "Bad Name", base: "http://app/cellb-host.js", scope });
  expect(posted).toEqual([{ failed: expect.stringMatching(/a browser host's name/) }]);
});

test("onStart gets the Worker's fetch and its gateway key before the page is told it is ready (statewalker-platform#369)", async () => {
  const { scope, posted } = fakeScope();
  const seen: { secret: string; path: string; posted: number }[] = [];
  await serveBrowserHost({
    name: "app",
    base: "http://app/cellb-host.js",
    scope,
    onStart: async (host) => {
      const res = await host.fetch(new Request("http://browser/runtimes/a/b/api/run"));
      seen.push({ secret: host.secret, path: (await res.json()).path, posted: posted.length });
    },
  });
  const vars = (started[0] as { config: { vars: Record<string, string> } }).config.vars;
  expect(seen).toEqual([
    { secret: vars.AUTH_SECRET_KEY, path: "/runtimes/a/b/api/run", posted: 0 },
  ]);
  expect(posted).toEqual([{ ready: true }]);
});

test("a failing onStart is posted as the host's failure", async () => {
  const { scope, posted } = fakeScope();
  await serveBrowserHost({
    name: "app",
    base: "http://app/cellb-host.js",
    scope,
    onStart: async () => {
      throw new Error("no relay");
    },
  });
  expect(String((posted[0] as { failed?: string }).failed)).toContain("no relay");
});

test("one holder of a pool: another waits, then is refused; a pool of another name is free", async () => {
  expect(await holdPool("held-pool", 50)).toBe(true);
  expect(await holdPool("held-pool", 50)).toBe(false);
  expect(await holdPool("other-pool", 50)).toBe(true);
});

test("the shipped files are fetched beside the worker, wherever the page is", async () => {
  const { scope } = fakeScope();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) =>
      String(url).endsWith("wrangler.json")
        ? Response.json({ name: "app", vars: { SHIPPED_URL: "./shipped/" } })
        : new Response("export default {}"),
    ),
  );
  await serveBrowserHost({ name: "app", base: "http://app/build/cellb-host.js", scope });
  const { config } = started[0] as { config: { vars: Record<string, string> } };
  expect(config.vars.SHIPPED_URL).toBe("http://app/build/shipped/");
});

test("what a fragment loads is isolated; the platform's own loaded code is not", async () => {
  const { scope } = fakeScope();
  await serveBrowserHost({ name: "app", base: "http://app/build/cellb-host.js", scope });
  const { isolateScript, isolates } = started[0] as {
    isolateScript: URL;
    isolates(id: string): boolean;
  };
  expect(isolateScript.href).toBe("http://app/build/cellb-isolate.js");
  const fragment = "org.example.notes@0123456789abcdef";
  for (const own of [
    "runtime@",
    "runtime@0123456789abcdef",
    "alice/alice/desk/runtime@0123456789abcdef",
    // the name of a runtime is a person's own words
    "alice/alice/my@desk/runtime@0123456789abcdef",
    // an id without a dot is one too
    "notes@0123456789abcdef",
    fragment,
    `${fragment}+loader`,
  ]) {
    expect(isPlatformCode(own), own).toBe(true);
    expect(isolates(own), own).toBe(false);
  }
  for (const loaded of [
    "pdf",
    "definition:0123456789abcdef",
    `${fragment}+loader/stuck`,
    `${fragment}+loader/x/runtime@0123456789abcdef`,
  ])
    expect(isolates(loaded), loaded).toBe(true);
});
