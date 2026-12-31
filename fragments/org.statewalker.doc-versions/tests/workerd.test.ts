// The versioned documents on workerd (statewalker/statewalker-root#863): the test application
// bundled as a Worker (tests/hosts/entry-workerd.ts, by Rolldown as the platform's builds do: one
// module, packages resolved as a browser does), served by `workerd serve` with Durable Objects on
// disk, and driven over HTTP through the edge as on any host. A .docx in a project the runtime
// stores (`sqlite`) gets versions in the fragment's instance (its Durable Object in that
// runtime), one of them by the change stream; they are compared part by part and downloaded; and
// after workerd is stopped and started again on the same disk they are all still there, and a
// version is restored. An agent kept from the document by a rule gets a 404.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asAgent, hex } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { unzipSync } from "fflate";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  CompareVersions,
  DownloadVersion,
  ListVersions,
  type PartChange,
  RestoreVersion,
  SaveVersion,
  type Version,
} from "../src/api.js";
import { base64, docx, fromBase64, partsOf } from "./fixtures.js";

const RT = "alice/docs";
const DOC = "resource://p/report.docx";
const require = createRequire(import.meta.url);
let proc: ChildProcess | undefined;
let base = "";
let dir = "";
let port = 0;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

/** workerd serving the bundle on `dir`'s disk. */
async function serve() {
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
}

async function stop() {
  const p = proc;
  proc = undefined;
  if (!p?.pid) return;
  const gone = new Promise((r) => p.once("exit", r));
  try {
    process.kill(-p.pid, "SIGTERM");
  } catch {
    return; // gone already
  }
  await gone;
  // that was its launcher: workerd itself may still drain what is in flight when it is told to
  // stop. It closes its port first and holds its databases a second or two more, so the
  // next one waits for the process group to be gone (statewalker-platform#229)
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(-p.pid, i === 50 ? "SIGKILL" : 0);
    } catch {
      return; // gone
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("workerd did not stop");
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "doc-versions-workerd-"));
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
  port = await freePort();
  mkdirSync(join(dir, "data"));
  writeFileSync(
    join(dir, "config.capnp"),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ (name = "app", worker = .app), (name = "disk", disk = (path = "${join(dir, "data")}", writable = true)) ],
  sockets = [ (name = "http", address = "127.0.0.1:${port}", http = (), service = "app") ],
);
const app :Workerd.Worker = (
  modules = [ (name = "worker.js", esModule = embed "worker.js") ],
  compatibilityDate = "2026-11-01",
  durableObjectNamespaces = [ ${["AppRuntimeDO", "FragmentDO", "ProfileDO"].map((c) => `(className = "${c}", uniqueKey = "docs-${c}", enableSql = true)`).join(", ")} ],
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
  await serve();
}, 120_000);

afterAll(stop);

const login = async (user: string) => {
  const res = await fetch(`${base}/auth/dev-login`, {
    method: "POST",
    body: JSON.stringify({ user }),
  });
  return ((await res.json()) as { token: string }).token;
};

async function call<T>(token: string, method: string, ...args: unknown[]) {
  const res = await fetch(`${base}/runtimes/alice/docs/api/${method}`, {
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

test("on workerd: versions in the fragment instance's Durable Object, compared, downloaded, kept across a restart", async () => {
  let alice = await login("alice");
  const created = await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.doc-versions.tests",
    projects: ["p"],
  });
  expect(created.status).toBe(200);
  const upload = (token: string, text: string, media = false) =>
    ok(
      token,
      { id: "system.files/upload" },
      {
        uri: "resource://p",
        files: [{ name: "report.docx", base64: base64(docx(text, { media })) }],
        onClash: "replace",
      },
    );
  const versionsOf = async (token: string) =>
    (await ok<{ versions: Version[] }>(token, ListVersions, { uri: DOC })).versions;

  await upload(alice, "Hello");
  const first = await ok<{ id: string; taken: boolean }>(alice, SaveVersion, {
    uri: DOC,
    message: "first",
  });
  expect(first.taken).toBe(true);
  // the change stream takes the next one
  await upload(alice, "Hello again", true);
  for (let i = 0; i < 100 && (await versionsOf(alice)).length < 2; i++)
    await new Promise((r) => setTimeout(r, 50));
  const two = await versionsOf(alice);
  expect(two.map((v) => [v.number, v.message, v.author])).toEqual([
    [2, "Changed", "alice"],
    [1, "first", "alice"],
  ]);
  const { changes } = await ok<{ changes: PartChange[] }>(alice, CompareVersions, {
    uri: DOC,
    from: first.id,
    to: two[0]?.id,
  });
  expect(changes.map((c) => [c.path, c.change])).toEqual([
    ["word/document.xml", "modified"],
    ["word/media/image1.png", "added"],
  ]);
  const down = await ok<{ base64: string }>(alice, DownloadVersion, { uri: DOC, id: first.id });
  expect(unzipSync(fromBase64(down.base64))).toEqual(partsOf(docx("Hello")));

  // workerd stopped and started again on the same disk: the versions are still there
  await stop();
  await serve();
  alice = await login("alice");
  expect((await versionsOf(alice)).map((v) => v.message)).toEqual(["Changed", "first"]);
  await ok(alice, RestoreVersion, { uri: DOC, id: first.id });
  const read = await ok<{ name: string; base64: string }>(
    alice,
    { id: "system.files/download" },
    { uri: DOC },
  );
  expect(unzipSync(fromBase64(read.base64))).toEqual(partsOf(docx("Hello")));
  expect((await versionsOf(alice))[0]?.message).toBe("Restored version 1");

  // an agent kept from the document by the owner's rule: a 404
  expect((await call(alice, "setRules", [{ path: DOC, mode: "hidden", agent: true }])).status).toBe(
    200,
  );
  expect(
    (await call(asAgent(alice, "assistant"), "run", ListVersions.id, { uri: DOC })).status,
  ).toBe(404);
}, 180_000);
