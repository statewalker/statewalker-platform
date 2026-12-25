// The search fragment on workerd (statewalker/statewalker-root#862): its test application bundled
// as a Worker (tests/hosts/entry-workerd.ts, by Rolldown as the platform's builds do: one module,
// packages resolved as a browser does), served by `workerd serve` with Durable Objects on disk
// (SQLite, `enableSql`), and driven over HTTP through the edge as on any host. A project stored in
// the runtime (`sqlite`) is indexed in the search fragment's instance (its Durable Object's own
// SQLite), searched, and filtered for a viewer and for an agent. The workerd binary comes with the
// `workerd` package (pinned in the catalog).

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asAgent, hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { type Hit, Search, Status } from "../src/api.js";
import { shipModel } from "./model.js";

const RT = "alice/search";
const require = createRequire(import.meta.url);
let proc: ChildProcess | undefined;
let base = "";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "search-workerd-"));
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    platform: "browser",
    external: ["cloudflare:workers"],
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  await build.write({ file: join(dir, "worker.js"), format: "esm", inlineDynamicImports: true });
  await build.close();
  const shipped = await shipModel();
  const keys = generateKeypair();
  const port = await freePort();
  mkdirSync(join(dir, "data"));
  writeFileSync(
    join(dir, "config.capnp"),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${join(dir, "data")}", writable = true)),
               (name = "shipped", disk = (path = "${shipped}", writable = false)),
               (name = "internet", network = (allow = ["public", "private", "local"])) ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed "worker.js") ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${["AppRuntimeDO", "FragmentDO", "ProfileDO"].map((c) => `(className = "${c}", uniqueKey = "search-${c}", enableSql = true)`).join(", ")} ],
  durableObjectStorage = (localDisk = "disk"),
  bindings = [ (name = "RUNTIME", durableObjectNamespace = "AppRuntimeDO"),
               (name = "FRAGMENT", durableObjectNamespace = "FragmentDO"),
               (name = "PROFILE", durableObjectNamespace = "ProfileDO"),
               (name = "SHIPPED", service = "shipped"),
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
  const res = await fetch(`${base}/runtimes/alice/search/api/${method}`, {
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

async function ok<T>(token: string, command: { id: string }, args: object): Promise<T> {
  const r = await call<T>(token, "run", command.id, args);
  if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
  return r.value as T;
}

test("on workerd: a project the runtime stores, indexed in the instance's SQLite, searched per caller", async () => {
  const alice = await login("alice");
  const created = await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.search.tests",
    projects: ["p"],
  });
  expect(created.status).toBe(200);
  expect((await call(alice, "share", "bob", "viewer")).status).toBe(200);
  const write = (uri: string, text: string) =>
    ok(alice, { id: "system.files/write" }, { uri, text });
  await write(
    "resource://p/guide/setup.md",
    "# Vector index\nThe vector index persists embeddings.",
  );
  await write("resource://p/secret/plan.md", "# Plan\nThe vector plan.");
  await write("resource://p/agents/notes.md", "# Notes\nVector notes, not for agents.");
  expect(
    (
      await call(alice, "setRules", [
        { path: "resource://p/secret", mode: "hidden", role: "viewer" },
        { path: "resource://p/agents", mode: "hidden", agent: true },
      ])
    ).status,
  ).toBe(200);
  const uris = (r: { results: Hit[] }) => r.results.map((h) => h.uri).sort();
  const all = await ok<{ results: Hit[] }>(alice, Search, { query: "vector" });
  expect(uris(all)).toEqual([
    "resource://p/agents/notes.md",
    "resource://p/guide/setup.md",
    "resource://p/secret/plan.md",
  ]);
  expect(all.results.find((h) => h.key === "vector-index")).toMatchObject({
    project: "resource://p",
    path: "guide/setup.md",
    startLine: 1,
  });
  // a viewer and an agent get only what they may see
  const bob = await login("bob");
  expect(uris(await ok(bob, Search, { query: "vector" }))).toEqual([
    "resource://p/agents/notes.md",
    "resource://p/guide/setup.md",
  ]);
  expect(uris(await ok(asAgent(alice, "assistant"), Search, { query: "vector" }))).toEqual([
    "resource://p/guide/setup.md",
    "resource://p/secret/plan.md",
  ]);
  // the change stream: a write is found without a new scan
  const { indexes } = await ok<{ indexes: { indexed: number }[] }>(alice, Status, {});
  await write("resource://p/guide/setup.md", "# Install\nUse the package manager.");
  expect(uris(await ok(alice, Search, { query: "package manager" }))).toEqual([
    "resource://p/guide/setup.md",
  ]);
  // by parts of words, on in this Worker (statewalker/statewalker-root#1098); what was read before
  // the first search is caught up with by the instance's alarm
  await vi.waitFor(async () => {
    const within = await ok<{ results: Hit[] }>(alice, Search, { query: "ackag" });
    expect(within.results.map((h) => [h.path, h.by])).toEqual([["guide/setup.md", ["parts"]]]);
  }, 20_000);
  const after = await ok<{ indexes: { indexed: number; documents: number }[] }>(alice, Status, {});
  expect(after.indexes[0]).toMatchObject({ indexed: indexes[0]?.indexed, documents: 3 });
  // by meaning, on the shipped model (statewalker/statewalker-root#1088): the instance's alarm
  // makes the vectors
  await write("resource://p/guide/fleet.md", "# Fleet\nOur automobile is blue.");
  await write("resource://p/secret/rental.md", "# Rental\nAn automobile to hire.");
  await vi.waitFor(async () => {
    const { indexes } = await ok<{ indexes: { documents: number; meaning: number }[] }>(
      alice,
      Status,
      {},
    );
    expect(indexes[0]).toMatchObject({ documents: 5, meaning: 5 });
  }, 20_000);
  const near = await ok<{ results: Hit[] }>(alice, Search, { query: "car" });
  expect(near.results.map((h) => [h.path, h.by])).toEqual([
    ["guide/fleet.md", ["meaning"]],
    ["secret/rental.md", ["meaning"]],
  ]);
  expect(uris(await ok(bob, Search, { query: "car" }))).toEqual(["resource://p/guide/fleet.md"]);
}, 120_000);
