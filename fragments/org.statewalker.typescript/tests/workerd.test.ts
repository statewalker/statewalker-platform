// The TypeScript fragment on workerd (statewalker/statewalker-root#860): its test application
// bundled as a Worker (tests/hosts/entry-workerd.ts, by Rolldown as the platform's builds do: one
// module, minified, packages resolved as a browser does), served by `workerd serve` with Durable
// Objects on disk, and driven over HTTP through the edge as on any host. TypeScript is in the
// bundle (its size checked against Cloudflare's limits) and evaluated on the first request; its
// libraries are fetched from a server on the loopback, as an application serves them beside its
// page. A project the runtime stores (`sqlite`) is answered per caller. The workerd binary comes
// with the `workerd` package (pinned in the catalog).

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { asAgent, hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";
import { DefinitionAt, Diagnostics, Symbols } from "../src/api.js";
import { nodeLibs } from "../src/node.js";
import { testRegistry } from "./registry.js";

const RT = "alice/ts";
const require = createRequire(import.meta.url);
let proc: ChildProcess | undefined;
let base = "";
let libs: Server | undefined;
let registry: Awaited<ReturnType<typeof testRegistry>> | undefined;
let bundle = { raw: 0, gzip: 0 };

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "typescript-workerd-"));
  // TypeScript's libraries, served as a page's build serves them
  libs = createHttpServer(async (req, res) => {
    const text = await nodeLibs(String(req.url).slice(1));
    res.writeHead(text === undefined ? 404 : 200, { "content-type": "text/plain" });
    res.end(text ?? "");
  });
  const libsPort = await freePort();
  await new Promise<void>((r) => libs?.listen(libsPort, "127.0.0.1", r));
  registry = await testRegistry({
    "@acme/sdk": { "1.0.0": { files: { "index.d.ts": "export declare const id: number;\n" } } },
  });
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    platform: "browser",
    external: ["cloudflare:workers"],
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    transform: {
      define: {
        __TS_LIBS__: JSON.stringify(`http://127.0.0.1:${libsPort}/`),
        __TYPES_REGISTRY__: JSON.stringify(registry.url),
      },
    },
    logLevel: "silent",
  });
  await build.write({
    file: join(dir, "worker.js"),
    format: "esm",
    codeSplitting: false,
    minify: true,
  });
  await build.close();
  bundle = {
    raw: statSync(join(dir, "worker.js")).size,
    gzip: gzipSync(readFileSync(join(dir, "worker.js"))).length,
  };
  const keys = generateKeypair();
  const port = await freePort();
  mkdirSync(join(dir, "data"));
  writeFileSync(
    join(dir, "config.capnp"),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${join(dir, "data")}", writable = true)),
               (name = "internet", network = (allow = ["public", "private", "local"])) ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed "worker.js") ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${["AppRuntimeDO", "FragmentDO", "ProfileDO"].map((c) => `(className = "${c}", uniqueKey = "typescript-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO"),
               (name = "AUTH_PUBLIC_KEY", text = "${hex(keys.publicKey)}"),
               (name = "AUTH_SECRET_KEY", text = "${hex(keys.secretKey)}"),
               (name = "AUTH_DEV", text = "1") ],
);
`,
  );
  base = `http://127.0.0.1:${port}`;
  proc = spawn(require.resolve("workerd/bin/workerd"), ["serve", join(dir, "config.capnp")], {
    stdio: ["ignore", "ignore", "inherit"],
    detached: true,
  });
  for (let i = 0; i < 300; i++) {
    try {
      await fetch(`${base}/`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("workerd did not start");
}, 120_000);

afterAll(async () => {
  libs?.close();
  void registry?.close();
  if (proc?.pid)
    try {
      process.kill(-proc.pid, "SIGTERM");
    } catch {
      // gone already
    }
});

const login = async (user: string) => {
  const res = await fetch(`${base}/auth/dev-login`, {
    method: "POST",
    body: JSON.stringify({ user }),
  });
  return ((await res.json()) as { token: string }).token;
};

async function call<T>(token: string, method: string, ...args: unknown[]) {
  const res = await fetch(`${base}/runtimes/alice/ts/api/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: RT, args }),
  });
  const body = (await res.json()) as {
    value?: T;
    error?: { code: string; message: string; data?: unknown };
  };
  // the envelope's message (statewalker/statewalker-root#1006)
  return { status: res.status, value: body.value, error: body.error?.message };
}

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
async function ok<T = any>(token: string, command: { id: string }, args: object): Promise<T> {
  const r = await call<T>(token, "run", command.id, args);
  if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
  return r.value as T;
}

test("the Worker with TypeScript fits Cloudflare's limits (3 MB gzipped on the free plan)", () => {
  expect(bundle.gzip).toBeGreaterThan(500_000);
  expect(bundle.gzip).toBeLessThan(3_000_000);
});

test("on workerd: symbols, diagnostics and definitions of a project the runtime stores, per caller", async () => {
  const alice = await login("alice");
  const bob = await login("bob");
  const created = await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.typescript.tests",
    projects: ["p"],
  });
  expect(created.status).toBe(200);
  expect((await call(alice, "share", "bob", "viewer")).status).toBe(200);
  const write = (uri: string, text: string) =>
    ok(alice, { id: "system.files/write" }, { uri, text });
  await write("resource://p/greet.ts", "export const greet = (n: string) => 'hi ' + n;\n");
  await write("resource://p/secret.ts", 'export const key: "k-42" = "k-42";\n');
  const main =
    'import { greet } from "./greet";\nimport { key } from "./secret";\ndocument.title = greet(key);\n';
  await write("resource://p/main.ts", main);

  const { symbols } = await ok(alice, Symbols, { uri: "resource://p/greet.ts" });
  expect(symbols.map((s: { name: string }) => s.name)).toEqual(["greet"]);
  expect((await ok(alice, Diagnostics, { uri: "resource://p/main.ts" })).diagnostics).toEqual([]);
  // a package's types, from the registry
  await write(
    "resource://p/id.ts",
    'import { id } from "@acme/sdk";\nexport const s: string = id;\n',
  );
  const { diagnostics } = await ok(alice, Diagnostics, { uri: "resource://p/id.ts" });
  expect(diagnostics.map((d: { code: number }) => d.code)).toEqual([2322]);
  expect(registry?.asked()).toEqual(["@acme/sdk@1.0.0"]);
  const { definitions } = await ok(alice, DefinitionAt, {
    uri: "resource://p/main.ts",
    line: 3,
    column: 18,
  });
  expect(definitions[0]).toMatchObject({ uri: "resource://p/greet.ts", line: 1 });

  // bob does not see secret.ts: it is not in his program, and its own answers are a 404
  expect(
    (
      await call(alice, "setRules", [
        { path: "resource://p/secret.ts", mode: "hidden", user: "bob" },
      ])
    ).status,
  ).toBe(200);
  const his = await ok(bob, Diagnostics, { uri: "resource://p/main.ts" });
  expect(his.diagnostics.map((d: { code: number }) => d.code)).toEqual([2307]);
  expect(JSON.stringify(his)).not.toMatch(/k-42/);
  expect((await call(bob, "run", Symbols.id, { uri: "resource://p/secret.ts" })).status).toBe(404);
  // an agent: TypeScript's reads are its tools, under its user's view
  const agent = asAgent(alice, "assistant");
  expect((await ok(agent, Symbols, { uri: "resource://p/secret.ts" })).symbols).toHaveLength(1);
}, 120_000);
