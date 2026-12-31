// The git fragment on workerd (statewalker/statewalker-root#858): its test application bundled
// as a Worker (tests/hosts/entry-workerd.ts, by Rolldown as the platform's builds do: one module,
// packages resolved as a browser does), served by `workerd serve` with Durable Objects on disk,
// and driven over HTTP through the edge as on any host. Projects are stored in the runtime
// (`sqlite`): a repository made there, committed, branched and restored, checkpoints in the
// fragment's instance, a push to the git CLI's own `http-backend` through workerd's fetch, and an
// agent's access. The workerd binary comes with the `workerd` package (pinned in the catalog).

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asAgent, hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  AddRemote,
  type Branches,
  Commit,
  type CommitInfo,
  CreateBranch,
  ExportBundle,
  GetStatus,
  ImportBundle,
  Init,
  ListBranches,
  ListCheckpoints,
  Log,
  Push,
  RestoreCheckpoint,
  type Status,
  TakeCheckpoint,
} from "../src/api.js";
import { folder, git } from "./cli.js";
import { serveGit } from "./http-backend.js";

const RT = "alice/git";
const require = createRequire(import.meta.url);
let proc: ChildProcess | undefined;
let base = "";
let closeGit: (() => Promise<void>) | undefined;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "git-workerd-"));
  const build = await rolldown({
    input: join(import.meta.dirname, "hosts", "entry-workerd.ts"),
    platform: "browser",
    external: ["cloudflare:workers"],
    resolve: { conditionNames: ["source", "browser", "import", "module", "default"] },
    logLevel: "silent",
  });
  await build.write({ file: join(dir, "worker.js"), format: "esm", inlineDynamicImports: true });
  await build.close();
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
  durableObjectNamespaces = [ ${["AppRuntimeDO", "FragmentDO", "ProfileDO"].map((c) => `(className = "${c}", uniqueKey = "git-${c}", enableSql = true)`).join(", ")} ],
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
  await closeGit?.();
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
  const res = await fetch(`${base}/runtimes/alice/git/api/${method}`, {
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

test("on workerd: a repository in a project the runtime stores, its history, checkpoints and a push", async () => {
  const alice = await login("alice");
  const created = await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.git.tests",
    projects: ["p"],
  });
  expect(created.status).toBe(200);
  const write = (uri: string, text: string) =>
    ok(alice, { id: "system.files/write" }, { uri, text });

  expect(await ok(alice, Init, { project: "p" })).toEqual({ created: true });
  await write("resource://p/a.txt", "one\n");
  expect((await ok<Status>(alice, GetStatus, { project: "p" })).entries).toEqual([
    { path: "a.txt", state: "untracked", unstaged: "?" },
  ]);
  const first = await ok<{ id: string }>(alice, Commit, { project: "p", message: "first" });
  await ok(alice, CreateBranch, { project: "p", name: "topic" });
  expect(await ok<Branches>(alice, ListBranches, { project: "p" })).toMatchObject({
    current: "main",
    branches: ["main", "topic"],
  });
  await write("resource://p/a.txt", "two\n");
  const second = await ok<{ id: string }>(alice, Commit, { project: "p", message: "second" });
  const { commits } = await ok<{ commits: CommitInfo[] }>(alice, Log, { project: "p" });
  expect(commits.map((c) => c.id)).toEqual([second.id, first.id]);

  // checkpoints in the fragment's instance (its own Durable Object), restored
  const cp = await ok<{ id: string }>(alice, TakeCheckpoint, { project: "p" });
  await write("resource://p/a.txt", "ruined\n");
  await ok(alice, RestoreCheckpoint, { project: "p", id: cp.id });
  expect(
    await ok<{ text: string }>(alice, { id: "system.files/read" }, { uri: "resource://p/a.txt" }),
  ).toMatchObject({ text: "two\n" });
  const listed = await ok<{ checkpoints: unknown[] }>(alice, ListCheckpoints, { project: "p" });
  expect(listed.checkpoints.length).toBeGreaterThan(1);

  // a push through workerd's fetch to the git CLI's own server; the CLI reads it
  const root = folder("git-served-");
  git(root, "init", "-q", "--bare", "-b", "main", "repo.git");
  git(join(root, "repo.git"), "config", "http.receivepack", "true");
  const server = await serveGit(root);
  closeGit = server.close;
  await ok(alice, AddRemote, { project: "p", name: "origin", url: server.url("repo.git") });
  await ok(alice, Push, { project: "p" });
  const bare = join(root, "repo.git");
  expect(git(bare, "rev-parse", "main").trim()).toBe(second.id);
  expect(git(bare, "log", "--format=%s", "main").trim().split("\n")).toEqual(["second", "first"]);
  git(bare, "fsck", "--strict");
  const clone = folder();
  git(clone, "clone", "-q", bare, ".");
  expect(git(clone, "show", "HEAD:a.txt")).toBe("two\n");

  // its history as one file, in the runtime's storage, and back into an empty project
  const bundle = "resource://p/p.bundle";
  await ok(alice, ExportBundle, { project: "p", file: bundle });
  expect(
    await ok(alice, ImportBundle, { project: "resource://p/copies/one", file: bundle }),
  ).toMatchObject({ imported: { diverged: [], kept: [] } });
  const copied = await ok<{ commits: CommitInfo[] }>(alice, Log, {
    project: "resource://p/copies/one",
  });
  expect(copied.commits.map((c) => c.id)).toEqual([second.id, first.id]);

  // an agent is told the history; a commit nobody allowed is a 404
  const agent = asAgent(alice, "assistant");
  expect((await call(agent, "run", GetStatus.id, { project: "p" })).status).toBe(200);
  const unasked = { project: "p", message: "x" };
  expect((await call(agent, "run", Commit.id, unasked)).status).toBe(404);
}, 120_000);
