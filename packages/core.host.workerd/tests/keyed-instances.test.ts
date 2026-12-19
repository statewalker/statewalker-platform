// Keyed fragment instances on workerd (statewalker/statewalker-root#954): a test application's
// Worker (tests/fixtures/entry-keyed.ts, bundled by Rolldown as the platform's builds do) under
// real `workerd serve`, driven through the edge. Each keyed instance keeps its own storage across a
// restart of workerd (every object evicted), instances reach each other, the main one lists their
// keys, and a keyed instance's alarm fires for its key.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hex } from "@statewalker/core.access";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { rolldown } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";
import { workerdConfig } from "../src/index.js";
import { keyedApp, keyedTokens as t } from "./fixtures/keyed-catalog.js";

const require = createRequire(import.meta.url);

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

let base = "";
let proc: ChildProcess | undefined;
let start: () => Promise<void>;

const stop = async () => {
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
};

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "keyed-instances-workerd-"));
  const build = await rolldown({
    input: join(import.meta.dirname, "fixtures", "entry-keyed.ts"),
    platform: "browser",
    external: ["cloudflare:workers"],
    resolve: {
      conditionNames: ["source", "workerd", "worker", "browser", "import", "module", "default"],
    },
    logLevel: "silent",
  });
  await build.write({ file: join(dir, "worker.js"), format: "esm", inlineDynamicImports: true });
  await build.close();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const keys = generateKeypair();
  const { capnp, args, disks } = workerdConfig({
    name: "keyed",
    modules: [{ name: "worker.js", esModule: "worker.js" }],
    compatibilityDate: "2026-11-01",
    address: `127.0.0.1:${port}`,
    data: join(dir, "data"),
    vars: {
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "1",
    },
  });
  for (const disk of disks) mkdirSync(disk, { recursive: true });
  writeFileSync(join(dir, "config.capnp"), capnp);
  start = async () => {
    proc = spawn(require.resolve("workerd/bin/workerd"), args(join(dir, "config.capnp")), {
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
  };
  await start();
}, 120_000);
afterAll(() => stop());

const RT = "alice/keyed";

/** A runtime method through the edge, as alice. */
async function call(method: string, ...args: unknown[]): Promise<unknown> {
  const login = await fetch(`${base}/auth/dev-login`, {
    method: "POST",
    body: JSON.stringify({ user: "alice" }),
  });
  const { token } = (await login.json()) as { token: string };
  const res = await fetch(`${base}/api/runtime/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: RT, args }),
  });
  const body = (await res.json()) as { value?: unknown; error?: string };
  if (res.status !== 200 || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.value;
}
const run = (c: { id: string }, args: object) => call("run", c.id, args);

test("on workerd: keyed instances keep their own storage, reach each other and fire their alarms", async () => {
  await call("create", { id: RT, owner: "alice", application: keyedApp.id });
  expect(await run(t.Put, { name: "item", value: "main" })).toBeNull();
  expect(await run(t.Put, { key: "a", name: "item", value: "A" })).toBe("a");
  await run(t.Relay, { key: "a", target: "b", name: "item", value: "B" });
  await run(t.Relay, { key: "b", target: null, name: "from-b", value: 1 });
  const at = Date.now() + 1_500;
  await run(t.Arm, { key: "b", at });

  // every object evicted: what each keeps is its own
  await stop();
  await start();
  expect(await run(t.Get, { name: "item" })).toBe("main");
  expect(await run(t.Get, { key: "a", name: "item" })).toBe("A");
  expect(await run(t.Get, { key: "b", name: "item" })).toBe("B");
  expect(await run(t.Get, { name: "from-b" })).toBe(1);
  expect(await run(t.Keys, { key: "a" })).toEqual(["a", "b"]);

  for (let i = 0; i < 100 && (await run(t.Get, { key: "b", name: "fired" })) === null; i++)
    await new Promise((r) => setTimeout(r, 100));
  expect(await run(t.Get, { key: "b", name: "fired" })).toBe("b");
  expect(await run(t.Get, { name: "fired" })).toBeNull();
}, 60_000);
